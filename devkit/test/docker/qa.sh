#!/usr/bin/env bash
# shellcheck disable=SC2016 # single quotes are intended: the command runs in a child shell or is a jq filter
# Every static check and test, on a clean Linux box. Run it through docker.sh.
# It works on a writable copy of the repository, so nothing in your checkout changes.
set -uo pipefail

SRC="${SRC:-/src}"
WORK="${WORK:-$HOME/work}"
FAILS=0
step() { printf '\n=== %s\n' "$*"; }
ok() { printf '  pass  %s\n' "$1"; }
bad() {
  printf '  FAIL  %s\n' "$1"
  FAILS=$((FAILS + 1))
}
check() {
  local what="$1"
  shift
  if "$@" >"$HOME/last.log" 2>&1; then ok "$what"; else
    bad "$what"
    sed 's/^/        /' "$HOME/last.log" | head -25
  fi
}

rm -rf "$WORK" && mkdir -p "$WORK"
tar -C "$SRC" --exclude=node_modules --exclude=.git --exclude=coverage -cf - . | tar -C "$WORK" -xf -
cd "$WORK" || exit 1
git init -q . && git add -A >/dev/null 2>&1 # so git ls-files and check-ignore behave like in the real repo

step "1. devkit: shellcheck, shfmt, tests"
SH=(devkit/devkit devkit/lib/*.sh devkit/packs/*.sh devkit/test/*.sh devkit/test/docker/*.sh)
check "shellcheck -x" shellcheck -x -P SCRIPTDIR "${SH[@]}"
check "shfmt (2 spaces, indented case)" shfmt -i 2 -ci -d "${SH[@]}"
check "bash -n on every script" bash -c 'for f in "$@"; do bash -n "$f" || exit 1; done' _ "${SH[@]}"
check "devkit unit tests" bash devkit/test/run.sh

step "2. repository checks"
check "i18n: locale files and shared copies" node scripts/check-i18n.mjs
check "every JSON file is valid" bash -c 'git ls-files "*.json" | grep -v package-lock | while read -r f; do jq -e . "$f" >/dev/null || { echo "$f"; exit 1; }; done'
check "no personal paths or addresses are committed" bash -c '! git grep -nIE "/Users/[a-z]+|/home/[a-z]+/Projects|[A-Za-z0-9._-]+@(gmail|outlook|hotmail)\.com" -- . ":!package-lock.json" ":!devkit/test" ":!plugins/claude/token-saver/test" | grep -v "yildizib/\(claude-code\|ai-dev-kit\)"'
check "AI tool folders are not tracked" bash -c '! git ls-files | grep -E "(^|/)\.(beads|serena|rtk|context-mode|basic-memory|claude|opencode|codex)/"'
check "every plugin has a README" bash -c 'for d in plugins/opencode/* plugins/claude/*; do [ -f "$d/README.md" ] || { echo "$d"; exit 1; }; done'

step "3. OpenCode plugins: install, types, format, tests"
for d in ssh-manager ssh-sidebar usage-sidebar; do
  p="plugins/opencode/$d"
  check "$d: npm ci" bash -c "cd $p && npm ci --ignore-scripts --no-audit --no-fund --silent"
  check "$d: type check" bash -c "cd $p && npm run check --silent"
done
check "ssh-manager: prettier" bash -c "cd plugins/opencode/ssh-manager && npm run format:check --silent"
check "ssh-sidebar: prettier" bash -c "cd plugins/opencode/ssh-sidebar && npm run format:check --silent"
check "ssh-manager: tests" bash -c "cd plugins/opencode/ssh-manager && npm test --silent"
check "usage-sidebar: tests" bash -c "cd plugins/opencode/usage-sidebar && node --test usage.test.ts"
check "worktree-sidebar: tests" bash -c "cd plugins/opencode/worktree-sidebar && node --test git-diff.test.js"
check "beads-sidebar: tests" bash -c "cd plugins/opencode/beads-sidebar && node --test devkit-env.test.js"
check "plain JS plugins parse" bash -c 'for f in plugins/opencode/{agents-sidebar,beads-sidebar,project-memory,worktree-sidebar}/*.js; do node --check "$f" || exit 1; done'

step "4. Claude Code plugins with the Claude CLI"
echo "claude $(claude --version 2>&1 | head -1)"
for d in mask task-tracker token-saver; do
  check "$d: claude plugin validate" bash -c "cd plugins/claude/$d && claude plugin validate ."
  check "$d: claude plugin test" bash -c "cd plugins/claude/$d && claude plugin test ."
done
check "token-saver: npm test" bash -c "cd plugins/claude/token-saver && npm test --silent"
check "mask: installer test" bash -c "cd plugins/claude/mask && bash test/install.test.sh"
check "token-saver and mask scripts parse" bash -c 'for f in plugins/claude/token-saver/scripts/*.js plugins/claude/token-saver/hooks/*.mjs; do node --check "$f" || exit 1; done'

printf '\n%s failed checks\n' "$FAILS"
[ "$FAILS" = "0" ]
