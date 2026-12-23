#!/usr/bin/env bash
# Prints the parts of the repository that a change touches, on one line, for the CI workflow.
#   ci-parts.sh <base> [<head>]     files changed between base and head (head defaults to HEAD)
# Parts: devkit, repo, opencode/<plugin>, claude/<plugin>, codex/<plugin>. Empty output: nothing to check.
# `repo` (i18n, JSON, personal paths, READMEs) is part of every non-empty result: it is cheap.
set -euo pipefail

base="${1:?usage: ci-parts.sh <base> [<head>]}"
head="${2:-HEAD}"
parts=""

add() {
  case " $parts " in *" $1 "*) ;; *) parts="$parts $1" ;; esac
}

while IFS= read -r file; do
  [ -n "$file" ] || continue
  add repo
  case "$file" in
    devkit/*) add devkit ;;
    plugins/opencode/*/*)
      name="${file#plugins/opencode/}"
      add "opencode/${name%%/*}"
      ;;
    plugins/codex/*/*)
      name="${file#plugins/codex/}"
      add "codex/${name%%/*}"
      ;;
    plugins/claude/*/*)
      name="${file#plugins/claude/}"
      add "claude/${name%%/*}"
      ;;
  esac
done < <(git diff --name-only "$base...$head")

# no parts is a normal answer, so an empty list must not fail under pipefail
printf '%s\n' "$parts" | tr ' ' '\n' | { grep -v '^$' || true; } | LC_ALL=C sort | tr '\n' ' ' | sed 's/ $//'
echo
