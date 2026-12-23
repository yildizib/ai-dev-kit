#!/usr/bin/env bash
# Tests scripts/ci-parts.sh on a throwaway git repository.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILS=0

git -C "$TMP" init -q .
git -C "$TMP" config user.email ci@example.invalid
git -C "$TMP" config user.name ci
mkdir -p "$TMP/devkit/lib" "$TMP/plugins/opencode/ssh-sidebar" "$TMP/plugins/claude/mask" "$TMP/plugins/codex/task-tracker" "$TMP/docs"
for f in devkit/lib/a.sh plugins/opencode/ssh-sidebar/a.ts plugins/claude/mask/a.ts plugins/codex/task-tracker/a.ts docs/a.md README.md; do echo base >"$TMP/$f"; done
git -C "$TMP" add -A && git -C "$TMP" commit -q -m base
BASE="$(git -C "$TMP" rev-parse HEAD)"

# expect "description" "expected parts" file...   (each file is changed, checked, then reset)
expect() {
  local what="$1" want="$2" got f
  shift 2
  for f in "$@"; do
    mkdir -p "$(dirname "$TMP/$f")"
    echo "changed $RANDOM" >>"$TMP/$f"
  done
  git -C "$TMP" add -A && git -C "$TMP" commit -q --allow-empty -m change
  got="$(cd "$TMP" && bash "$HERE/ci-parts.sh" "$BASE")"
  if [ "$got" = "$want" ]; then
    printf '  pass  %s\n' "$what"
  else
    printf '  FAIL  %s (wanted "%s", got "%s")\n' "$what" "$want" "$got"
    FAILS=$((FAILS + 1))
  fi
  git -C "$TMP" reset -q --hard "$BASE"
}

expect "nothing changed gives nothing" ""
expect "a devkit file" "devkit repo" devkit/lib/a.sh
expect "one OpenCode plugin" "opencode/ssh-sidebar repo" plugins/opencode/ssh-sidebar/a.ts
expect "one Claude plugin" "claude/mask repo" plugins/claude/mask/a.ts
expect "one Codex plugin" "codex/task-tracker repo" plugins/codex/task-tracker/a.ts
expect "a new file in a plugin folder" "opencode/ssh-sidebar repo" plugins/opencode/ssh-sidebar/new/deep.ts
expect "docs only" "repo" docs/a.md
expect "a root file" "repo" README.md
expect "a workflow" "repo" .github/workflows/ci.yml
expect "devkit and two plugins" "claude/mask devkit opencode/ssh-sidebar repo" devkit/lib/a.sh plugins/claude/mask/a.ts plugins/opencode/ssh-sidebar/a.ts
expect "a file directly under plugins/" "repo" plugins/README.md

[ "$FAILS" = "0" ]
