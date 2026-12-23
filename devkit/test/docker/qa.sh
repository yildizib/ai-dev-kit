#!/usr/bin/env bash
# shellcheck disable=SC2016 # single quotes are intended: the command runs in a child shell or is a jq filter
# Every static check and test, on a clean Linux box. Run it through docker.sh.
# It works on a writable copy of the repository, so nothing in your checkout changes.
# PARTS limits the run to what a change touched (scripts/ci-parts.sh prints it): "all" (default), or a
# space list of devkit, repo, opencode/<plugin>, claude/<plugin>.
set -uo pipefail

PARTS="${PARTS:-all}"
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

# part name: this run covers the part.
part() {
  [ "$PARTS" = "all" ] && return 0
  case " $PARTS " in *" $1 "*) return 0 ;; *) return 1 ;; esac
}

rm -rf "$WORK" && mkdir -p "$WORK"
tar -C "$SRC" --exclude=node_modules --exclude=.git --exclude=coverage -cf - . | tar -C "$WORK" -xf -
cd "$WORK" || exit 1
git init -q . && git add -A >/dev/null 2>&1 # so git ls-files and check-ignore behave like in the real repo

if part devkit; then
  step "1. devkit: shellcheck, shfmt, tests"
  SH=(devkit/devkit devkit/lib/*.sh devkit/packs/*.sh devkit/test/*.sh devkit/test/docker/*.sh)
  check "shellcheck -x" shellcheck -x -P SCRIPTDIR "${SH[@]}"
  check "shfmt (2 spaces, indented case)" shfmt -i 2 -ci -d "${SH[@]}"
  check "bash -n on every script" bash -c 'for f in "$@"; do bash -n "$f" || exit 1; done' _ "${SH[@]}"
  check "devkit unit tests" bash devkit/test/run.sh
fi

if part repo; then
  step "2. repository checks"
  check "scripts/ and install.sh: shellcheck and shfmt" bash -c 'shellcheck -x -P SCRIPTDIR scripts/*.sh install.sh && shfmt -i 2 -ci -d scripts/*.sh install.sh'
  check "i18n: locale files and shared copies" node scripts/check-i18n.mjs
  check "shared task core: every copy is identical" node scripts/check-shared.mjs
  check "shared task core: tests" node --test plugins/shared/task-core/core.test.ts
  check "ci-parts: a change maps to the parts it touches" bash scripts/test-ci-parts.sh
  check "every JSON file is valid" bash -c 'git ls-files "*.json" | grep -v package-lock | while read -r f; do jq -e . "$f" >/dev/null || { echo "$f"; exit 1; }; done'
  check "no personal paths or addresses are committed" bash -c '! git grep -nIE "/Users/[a-z]+|/home/[a-z]+/Projects|[A-Za-z0-9._-]+@(gmail|outlook|hotmail)\.com" -- . ":!package-lock.json" ":!devkit/test" ":!plugins/claude/token-saver/test" | grep -v "yildizib/\(claude-code\|ai-dev-kit\)"'
  check "AI tool folders are not tracked" bash -c '! git ls-files | grep -E "(^|/)\.(beads|serena|rtk|context-mode|basic-memory|claude|opencode|codex)/"'
  check "every plugin has a README" bash -c 'for d in plugins/opencode/* plugins/claude/* plugins/codex/*; do [ -f "$d/README.md" ] || { echo "$d"; exit 1; }; done'
fi

# opencode_plugin name: the checks of one OpenCode plugin. A plugin without checks here fails, so none goes untested.
opencode_plugin() {
  local d="$1" p="plugins/opencode/$1" known=0
  case "$d" in ssh-manager | ssh-sidebar | usage-sidebar | task-tracker | tasks-sidebar)
    known=1
    check "$d: npm ci" bash -c "cd $p && npm ci --ignore-scripts --no-audit --no-fund --silent"
    check "$d: type check" bash -c "cd $p && npm run check --silent"
    ;;
  esac
  case "$d" in ssh-manager | ssh-sidebar)
    check "$d: prettier" bash -c "cd $p && npm run format:check --silent"
    ;;
  esac
  case "$d" in
    ssh-manager) check "$d: tests" bash -c "cd $p && npm test --silent" ;;
    usage-sidebar) check "$d: tests" bash -c "cd $p && node --test usage.test.ts" ;;
    task-tracker) check "$d: tests" bash -c "cd $p && node --test index.test.ts" ;;
    tasks-sidebar) check "$d: tests" bash -c "cd $p && node --test board.test.ts" ;;
    worktree-sidebar) check "$d: tests" bash -c "cd $p && node --test git-diff.test.js" ;;
    beads-sidebar) check "$d: tests" bash -c "cd $p && node --test devkit-env.test.js" ;;
  esac
  case "$d" in agents-sidebar | beads-sidebar | project-memory | worktree-sidebar)
    known=1
    check "$d: plain JS parses" bash -c "for f in $p/*.js; do node --check \"\$f\" || exit 1; done"
    ;;
  esac
  [ "$known" = "1" ] || bad "$d: no checks are defined for this OpenCode plugin (add them to qa.sh)"
}

# claude_plugin name: the checks of one Claude Code plugin (same rule: unknown plugins fail).
claude_plugin() {
  local d="$1" p="plugins/claude/$1"
  case "$d" in mask | task-tracker | token-saver) ;; *)
    bad "$d: no checks are defined for this Claude Code plugin (add them to qa.sh)"
    return 0
    ;;
  esac
  check "$d: claude plugin validate" bash -c "cd $p && claude plugin validate ."
  check "$d: claude plugin test" bash -c "cd $p && claude plugin test ."
  case "$d" in
    token-saver)
      check "$d: npm test" bash -c "cd $p && npm test --silent"
      check "$d: scripts parse" bash -c "for f in $p/scripts/*.js $p/hooks/*.mjs; do node --check \"\$f\" || exit 1; done"
      ;;
    mask) check "$d: installer test" bash -c "cd $p && bash test/install.test.sh" ;;
  esac
}

step "3. OpenCode plugins: install, types, format, tests"
for dir in plugins/opencode/*/; do
  d="$(basename "$dir")"
  if part "opencode/$d"; then opencode_plugin "$d"; fi
done

# codex_plugin name: the checks of one Codex plugin (unknown plugins fail too).
codex_plugin() {
  local d="$1" p="plugins/codex/$1"
  case "$d" in task-tracker) ;; *)
    bad "$d: no checks are defined for this Codex plugin (add them to qa.sh)"
    return 0
    ;;
  esac
  check "$d: manifest and MCP config are valid JSON" bash -c "jq -e '.name and .skills and .mcpServers' $p/.codex-plugin/plugin.json >/dev/null && jq -e '.mcpServers | length > 0' $p/.mcp.json >/dev/null"
  check "$d: tests" bash -c "cd $p && node --test server.test.ts"
}
step "3b. Codex plugins"
for dir in plugins/codex/*/; do
  d="$(basename "$dir")"
  if part "codex/$d"; then codex_plugin "$d"; fi
done
step "4. Claude Code plugins with the Claude CLI"
echo "claude $(claude --version 2>&1 | head -1)"
for dir in plugins/claude/*/; do
  d="$(basename "$dir")"
  if part "claude/$d"; then claude_plugin "$d"; fi
done

printf '\n%s failed checks\n' "$FAILS"
[ "$FAILS" = "0" ]
