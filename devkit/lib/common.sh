#!/usr/bin/env bash
# Shared helpers: logging, dry-run, backups, platform checks.
# Works with bash 3.2 (the macOS default): no associative arrays, no ${var,,}.

DRY_RUN="${DRY_RUN:-0}"
YES="${YES:-0}"
DEVKIT_EXIT=0 # raised by doctor: 0 ok, 1 warnings, 2 errors
FIX_HINTS=""  # fix commands doctor suggested, one per line

if [ -t 1 ]; then
  C_RED=$'\033[31m'
  C_GREEN=$'\033[32m'
  C_YELLOW=$'\033[33m'
  C_DIM=$'\033[2m'
  C_OFF=$'\033[0m'
else
  C_RED=""
  C_GREEN=""
  C_YELLOW=""
  C_DIM=""
  C_OFF=""
fi

info() { printf '%s\n' "$*"; }
ok() { printf '%sOK%s    %s\n' "$C_GREEN" "$C_OFF" "$*"; }
warn() { printf '%sWARN%s  %s\n' "$C_YELLOW" "$C_OFF" "$*" >&2; }
fail() { printf '%sFAIL%s  %s\n' "$C_RED" "$C_OFF" "$*" >&2; }
die() {
  printf '%sdevkit:%s %s\n' "$C_RED" "$C_OFF" "$*" >&2
  exit 1
}

is_dry() { [ "$DRY_RUN" = "1" ]; }

# Prints a planned step. Used by every code path that would change something.
plan() { printf '%s[plan]%s %s\n' "$C_DIM" "$C_OFF" "$*"; }

# Runs a command, or only prints it under --dry-run. All side effects go through here.
run() {
  if is_dry; then
    plan "$*"
    return 0
  fi
  "$@"
}

have() { command -v "$1" >/dev/null 2>&1; }

os_name() {
  case "$(uname -s)" in
    Darwin) echo darwin ;;
    Linux) echo linux ;;
    *) echo other ;;
  esac
}

devkit_home() { printf '%s' "${DEVKIT_HOME:-$HOME/.devkit}"; }

# confirm "question": true with --yes, false without a terminal.
confirm() {
  [ "$YES" = "1" ] && return 0
  [ -t 0 ] || return 1
  local reply
  printf '%s [y/N] ' "$1" >&2
  read -r reply || return 1
  case "$reply" in y | Y | yes | YES) return 0 ;; *) return 1 ;; esac
}

# backup_file path: timestamped copy under <devkit home>/backups, with the original path recorded next to it
# (so `devkit restore` knows where it goes). Keeps the newest few per file. No-op for missing files.
backup_file() {
  local file="$1" dir stamp name n=0 dest last rest
  [ -f "$file" ] || return 0
  dir="$(devkit_home)/backups"
  stamp="$(date +%Y%m%d-%H%M%S)"
  name="$stamp-$(basename "$file")"
  if is_dry; then
    plan "backup $file -> $dir/$name"
    return 0
  fi
  mkdir -p "$dir"
  dest="$dir/$name"
  # Two backups in the same second get a counter (.001, .002 ...) that sorts after the one before it.
  # Look at the newest backup, not at free names: pruning frees old names and would break the order.
  last="$(find "$dir" -maxdepth 1 -type f ! -name '*.origin' -print | sed 's|.*/||' | sort | tail -n 1)"
  if [ "${last:0:15}" = "$stamp" ]; then
    rest="${last:15}"
    case "$rest" in .*) n=$((10#${rest:1:3} + 1)) ;; *) n=1 ;; esac
    dest="$dir/$stamp.$(printf %03d "$n")-$(basename "$file")"
  fi
  cp -p "$file" "$dest"
  printf '%s\n' "$file" >"$dest.origin"
  backups_prune "$file"
}

# version_of cmd: first line of "<cmd> --version", or empty.
version_of() {
  local out
  out="$("$1" --version 2>/dev/null | head -n 1)" || true
  printf '%s' "$out"
}

# The Python that every `uv tool install` uses. Without it uv takes the newest Python it finds (3.15 on a
# current Mac), and dependencies such as onnxruntime (via basic-memory) have no wheels for it yet.
# shellcheck disable=SC2034 # read by the packs that install with uv
TOOL_PYTHON=3.13

# ---- tested tool versions ------------------------------------------------
# versions.json lists the version of every tool that devkit's tests ran against.
# DEVKIT_VERSIONS points at another file (the unit tests use it).
versions_file() { printf '%s' "${DEVKIT_VERSIONS:-$DEVKIT_ROOT/versions.json}"; }

# tested_version tool: the tested version, or empty when the tool is not listed.
tested_version() {
  [ -f "$(versions_file)" ] || return 0
  jq -r --arg t "$1" '.[$t] // empty' "$(versions_file)"
}

# pinned_version tool: the version to install. Empty with --latest.
pinned_version() {
  [ "${LATEST:-0}" = "1" ] && return 0
  tested_version "$1"
}

# pin_suffix tool sep: "==1.2.3" or "@1.2.3" for the pinned version, nothing when there is none.
pin_suffix() {
  local v
  v="$(pinned_version "$1")"
  [ -z "$v" ] || printf '%s%s' "$2" "$v"
  return 0
}

# semver_of text: the first x.y.z in the text, or empty.
semver_of() { printf '%s' "$1" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true; }

# version_ge a b: true when version a is at least b (x.y.z; missing parts count as 0). No GNU sort -V needed.
version_ge() {
  local IFS=. i x y
  local -a a b
  read -r -a a <<<"${1#v}"
  read -r -a b <<<"${2#v}"
  for i in 0 1 2; do
    x="${a[$i]:-0}"
    y="${b[$i]:-0}"
    x="${x//[!0-9]/}"
    y="${y//[!0-9]/}"
    [ "${x:-0}" -gt "${y:-0}" ] && return 0
    [ "${x:-0}" -lt "${y:-0}" ] && return 1
  done
  return 0
}

# ---- doctor result lines -------------------------------------------------
JSON_ROWS=""
JSON_OUT=0

# report LEVEL pack message [hint]   (LEVEL: OK WARN FAIL)
report() {
  local level="$1" pack="$2" message="$3" hint="${4:-}"
  case "$level" in WARN | FAIL) [ -n "$hint" ] && FIX_HINTS="$FIX_HINTS$hint"$'\n' ;; esac
  case "$level" in
    WARN) [ "$DEVKIT_EXIT" -lt 1 ] && DEVKIT_EXIT=1 ;;
    FAIL) DEVKIT_EXIT=2 ;;
  esac
  if [ "$JSON_OUT" = "1" ]; then
    JSON_ROWS="$JSON_ROWS$(jq -cn --arg l "$level" --arg p "$pack" --arg m "$message" --arg h "$hint" \
      '{level:$l,pack:$p,message:$m,hint:$h}')"$'\n'
    return 0
  fi
  local line="$pack  $message"
  [ -n "$hint" ] && line="$line  → $hint"
  case "$level" in
    OK) ok "$line" ;;
    WARN) warn "$line" ;;
    *) fail "$line" ;;
  esac
}
