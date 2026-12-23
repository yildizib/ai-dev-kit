#!/usr/bin/env bash
# Installs or updates devkit from a GitHub release.
#
#   curl -fsSL https://raw.githubusercontent.com/yildizib/ai-dev-kit/main/install.sh | bash
#   bash install.sh [<tag>] [--check]
#
# It downloads the release tag (the newest one unless you name it), unpacks it under
# ~/.devkit/ai-dev-kit/<tag>, points ~/.devkit/ai-dev-kit/current at it and links
# ~/.local/bin/devkit to it. The previous release stays for one rollback. It never edits your shell profile.
#
# Settings (environment): DEVKIT_HOME (default ~/.devkit), DEVKIT_BIN_DIR (default ~/.local/bin),
# DEVKIT_REPO_URL (default https://github.com/yildizib/ai-dev-kit),
# DEVKIT_LATEST_TAG and DEVKIT_ARCHIVE_URL (used by the tests to skip GitHub).
set -euo pipefail

REPO_URL="${DEVKIT_REPO_URL:-https://github.com/yildizib/ai-dev-kit}"
HOME_DIR="${DEVKIT_HOME:-$HOME/.devkit}"
BIN_DIR="${DEVKIT_BIN_DIR:-$HOME/.local/bin}"
ROOT="$HOME_DIR/ai-dev-kit"
KEEP=2 # releases kept on disk: the current one and one to roll back to

say() { printf 'install.sh  %s\n' "$*"; }
fail() {
  printf 'install.sh  ERROR  %s\n' "$*" >&2
  exit 1
}

command -v curl >/dev/null 2>&1 || fail "curl is required"
command -v tar >/dev/null 2>&1 || fail "tar is required"
command -v jq >/dev/null 2>&1 || say "WARN  jq is missing; devkit needs it (brew install jq, or your package manager)"

# latest_tag: the newest release tag, read from the redirect of /releases/latest (no API token, no rate limit).
latest_tag() {
  if [ -n "${DEVKIT_LATEST_TAG:-}" ]; then
    printf '%s' "$DEVKIT_LATEST_TAG"
    return 0
  fi
  local url
  url="$(curl -fsSL -o /dev/null -w '%{url_effective}' "$REPO_URL/releases/latest")" || fail "could not reach $REPO_URL"
  printf '%s' "${url##*/}"
}

valid_tag() {
  case "$1" in
    "" | *[!0-9A-Za-z._-]* | -*) return 1 ;;
    v[0-9]* | [0-9]*) return 0 ;;
    *) return 1 ;;
  esac
}

installed_version() {
  [ -f "$ROOT/current/devkit/VERSION" ] || return 0
  tr -d '[:space:]' <"$ROOT/current/devkit/VERSION"
}

main() {
  local tag="" check=0 arg
  for arg in "$@"; do
    case "$arg" in
      --check) check=1 ;;
      -h | --help)
        sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
        exit 0
        ;;
      -*) fail "unknown option: $arg" ;;
      *) tag="$arg" ;;
    esac
  done
  [ -n "$tag" ] || tag="$(latest_tag)"
  valid_tag "$tag" || fail "not a release tag: $tag"

  local have want
  have="$(installed_version)"
  want="${tag#v}"
  if [ "$check" = "1" ]; then
    if [ -z "$have" ]; then
      say "devkit is not installed here; the newest release is $tag"
    elif [ "$have" = "$want" ]; then
      say "devkit $have is the newest release"
    else
      say "devkit $have is installed; $tag is available (run: devkit self-update)"
    fi
    exit 0
  fi
  if [ "$have" = "$want" ] && [ -d "$ROOT/$tag" ]; then
    say "devkit $have is already installed; nothing to do"
    link_bin
    exit 0
  fi

  local archive tmp
  archive="${DEVKIT_ARCHIVE_URL:-$REPO_URL/archive/refs/tags/$tag.tar.gz}"
  mkdir -p "$ROOT"
  tmp="$(mktemp -d "$ROOT/.download.XXXXXX")"
  # shellcheck disable=SC2064 # expand now: the path is fixed
  trap "rm -rf '$tmp'" EXIT
  say "downloading $tag"
  curl -fsSL "$archive" -o "$tmp/release.tar.gz" || fail "could not download $archive"
  mkdir "$tmp/tree"
  tar -xzf "$tmp/release.tar.gz" -C "$tmp/tree" --strip-components=1 || fail "the download is not a valid archive"
  if [ ! -f "$tmp/tree/devkit/devkit" ] || [ ! -f "$tmp/tree/devkit/VERSION" ]; then
    fail "the archive does not look like ai-dev-kit (devkit/devkit is missing)"
  fi

  rm -rf "${ROOT:?}/$tag"
  mv "$tmp/tree" "$ROOT/$tag"
  # (mv onto a link to a folder would move into that folder, so replace the link itself)
  rm -f "$ROOT/current"
  ln -s "$ROOT/$tag" "$ROOT/current"
  link_bin
  prune "$tag"
  say "devkit $(tr -d '[:space:]' <"$ROOT/$tag/devkit/VERSION") is ready: $BIN_DIR/devkit"
  case ":$PATH:" in *":$BIN_DIR:"*) ;; *) say "NOTE  $BIN_DIR is not on your PATH; add it to your shell profile" ;; esac
}

# link_bin: BIN_DIR/devkit -> the current release. A file that is not a symlink is not ours to replace.
link_bin() {
  mkdir -p "$BIN_DIR"
  if [ -e "$BIN_DIR/devkit" ] && [ ! -L "$BIN_DIR/devkit" ]; then
    say "WARN  $BIN_DIR/devkit exists and is not a link; left alone. Run $ROOT/current/devkit/devkit instead"
    return 0
  fi
  ln -sfn "$ROOT/current/devkit/devkit" "$BIN_DIR/devkit"
}

# prune keep-tag: delete the oldest release folders, keeping $KEEP (the new one included).
prune() {
  local keep_tag="$1" dir count=0
  # newest first; "current" and hidden folders are not releases
  # shellcheck disable=SC2012 # folder names are release tags
  ls -t "$ROOT" 2>/dev/null | while IFS= read -r dir; do
    case "$dir" in current | .*) continue ;; esac
    [ -d "$ROOT/$dir" ] || continue
    count=$((count + 1))
    if [ "$count" -gt "$KEEP" ] && [ "$dir" != "$keep_tag" ]; then rm -rf "${ROOT:?}/$dir"; fi
  done
}

main "$@"
