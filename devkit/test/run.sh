#!/usr/bin/env bash
# shellcheck disable=SC2016 # single quotes are intended: the command runs in a child shell or is a jq filter
# devkit tests. Everything runs in a temporary HOME with fake tools on PATH:
# nothing is installed and your real agent configuration is never touched.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEVKIT="$ROOT/devkit"
FAILS=0
CASES=0
SANDBOX="$(mktemp -d)"
export DEVKIT_ISOLATED=1 # tool lookup stays on PATH and the temporary HOME, never the real Homebrew folders
trap 'rm -rf "$SANDBOX"' EXIT

# ---- fake tools ---------------------------------------------------------------
STUBS="$SANDBOX/stubs"
mkdir -p "$STUBS"
make_stub() {
  local tool="$1"
  cat >"$STUBS/$tool" <<EOF
#!/bin/sh
echo "$tool \$* (cwd=\$PWD, serena_home=\${SERENA_HOME:-})" >>"\${STUB_LOG:-/dev/null}"
case "\$1" in setup) cat >/dev/null ;; esac
case "\$1" in --version) echo "$tool 9.9.9" ;; esac
exit 0
EOF
  chmod +x "$STUBS/$tool"
}
for tool in basic-memory serena bd beads-mcp context-mode rtk uv brew npm claude codex; do make_stub "$tool"; done
# node answers `node -p ...` with $STUB_NODE_VERSION (default: new enough for context-mode)
printf '#!/bin/sh\necho "${STUB_NODE_VERSION:-24.15.0}"\n' >"$STUBS/node"
chmod +x "$STUBS/node"

# ---- helpers ------------------------------------------------------------------
new_env() {
  T="$(mktemp -d "$SANDBOX/case.XXXXXX")"
  export HOME="$T/home" DEVKIT_HOME="$T/home/.devkit" XDG_CONFIG_HOME="$T/home/.config"
  export STUB_LOG="$T/stub.log"
  JQ_DIR="$(dirname "$(command -v jq)")"
  export PATH="$STUBS:/usr/bin:/bin:/usr/sbin:/sbin:$JQ_DIR"
  mkdir -p "$HOME" "$T/proj"
  : >"$STUB_LOG"
}
dk() { "$DEVKIT" "$@"; }
# The fake tools all report 9.9.9, so that is the "tested" version unless a case says otherwise.
printf '{"basic-memory":"9.9.9","serena":"9.9.9","context-mode":"9.9.9","bd":"9.9.9","beads-mcp":"9.9.9","rtk":"9.9.9"}\n' >"$SANDBOX/versions.json"
export DEVKIT_VERSIONS="$SANDBOX/versions.json"
snapshot() { (cd "$HOME" && find . -type f -not -path './.devkit/backups/*' -exec shasum {} + 2>/dev/null | sort | shasum); }

pass() { printf '  pass  %s\n' "$1"; }
fail() {
  printf '  FAIL  %s\n' "$1"
  FAILS=$((FAILS + 1))
}
check() { # check "description" command...
  local what="$1"
  shift
  if "$@" >/dev/null 2>&1; then pass "$what"; else fail "$what"; fi
}
check_not() {
  local what="$1"
  shift
  if "$@" >/dev/null 2>&1; then fail "$what"; else pass "$what"; fi
}
case_start() {
  CASES=$((CASES + 1))
  printf '\n%s\n' "$1"
  new_env
}

# ---- cases --------------------------------------------------------------------
case_start "dry run changes nothing"
before="$(snapshot)"
dk install basic-memory beads --opencode --claude --codex --global --dry-run >"$T/out.txt" 2>&1
check "no file was created or changed" test "$before" = "$(snapshot)"
check "the plan is printed" grep -q '^\[plan\]' "$T/out.txt"
check "the run says nothing was changed" grep -q 'Dry run' "$T/out.txt"

case_start "install writes agent entries and records tool paths and data folders"
dk install basic-memory beads --opencode --claude --codex --global >"$T/out.txt" 2>&1
check "opencode entry" jq -e '.mcp["basic-memory"].command[1] == "mcp"' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "opencode keeps the schema key" jq -e '.["$schema"]' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "claude entry" jq -e '.mcpServers.beads.command | endswith("beads-mcp")' "$HOME/.claude.json"
check "codex block" grep -q '^\[mcp_servers.basic-memory\]' "$HOME/.codex/config.toml"
check "data env points into the devkit home" jq -e --arg d "$DEVKIT_HOME/basic-memory" '.mcp["basic-memory"].environment.BASIC_MEMORY_CONFIG_DIR == $d' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "data folder exists" test -d "$DEVKIT_HOME/basic-memory"
check "tool path recorded" jq -e '.tools["basic-memory"] | endswith("basic-memory")' "$DEVKIT_HOME/config.json"
check "state lists six entries" jq -e '.managed | length == 6' "$DEVKIT_HOME/state.json"
check "home is private" test "$(stat -c '%a' "$DEVKIT_HOME" 2>/dev/null || stat -f '%Lp' "$DEVKIT_HOME")" = "700"

case_start "a second install changes nothing"
dk install basic-memory --opencode --claude --codex --global >/dev/null 2>&1
before="$(snapshot)"
dk install basic-memory --opencode --claude --codex --global >/dev/null 2>&1
check "files are byte-identical" test "$before" = "$(snapshot)"

case_start "an entry devkit did not write is left alone unless --force"
mkdir -p "$XDG_CONFIG_HOME/opencode"
printf '{"mcp":{"basic-memory":{"type":"local","command":["mine"]},"other":{"type":"local","command":["x"]}}}\n' >"$XDG_CONFIG_HOME/opencode/opencode.json"
dk install basic-memory --opencode --global >"$T/out.txt" 2>&1
check "the user's entry is kept" jq -e '.mcp["basic-memory"].command == ["mine"]' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "a warning explains why" grep -q 'did not write' "$T/out.txt"
dk install basic-memory --opencode --global --force >/dev/null 2>&1
check "--force replaces it" jq -e '.mcp["basic-memory"].command[1] == "mcp"' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "other entries survive" jq -e '.mcp.other.command == ["x"]' "$XDG_CONFIG_HOME/opencode/opencode.json"

case_start "uninstall removes only what devkit wrote"
printf '[model]\nname = "keep-me"\n' >"$HOME/.codex-pre" && mkdir -p "$HOME/.codex" && mv "$HOME/.codex-pre" "$HOME/.codex/config.toml"
mkdir -p "$XDG_CONFIG_HOME/opencode"
printf '{"theme":"dark","mcp":{"mine":{"type":"local","command":["m"]}}}\n' >"$XDG_CONFIG_HOME/opencode/opencode.json"
dk install basic-memory --opencode --codex --global >/dev/null 2>&1
dk uninstall basic-memory --keep-tool >/dev/null 2>&1
check "opencode: devkit entry gone" jq -e '.mcp | has("basic-memory") | not' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "opencode: user entry and settings kept" jq -e '.mcp.mine.command == ["m"] and .theme == "dark"' "$XDG_CONFIG_HOME/opencode/opencode.json"
check "codex: block gone" test -z "$(grep 'devkit:basic-memory' "$HOME/.codex/config.toml" || true)"
check "codex: user settings kept" grep -q 'keep-me' "$HOME/.codex/config.toml"
check "state is empty again" jq -e '.managed | length == 0' "$DEVKIT_HOME/state.json"
check "data folder is kept" test -d "$DEVKIT_HOME/basic-memory"

case_start "existing legacy data is kept in use unless --migrate"
mkdir -p "$HOME/.basic-memory" && echo '{"projects":{}}' >"$HOME/.basic-memory/config.json"
dk install basic-memory --opencode --global >"$T/out.txt" 2>&1
check "config points at the legacy folder" jq -e --arg d "$HOME/.basic-memory" '.data["basic-memory"] == $d' "$DEVKIT_HOME/config.json"
check "a warning mentions --migrate" grep -q -- '--migrate' "$T/out.txt"
dk uninstall basic-memory --keep-tool >/dev/null 2>&1
rm -rf "$DEVKIT_HOME/basic-memory"
dk install basic-memory --opencode --global --migrate >/dev/null 2>&1
check "--migrate copies the data" test -f "$DEVKIT_HOME/basic-memory/config.json"
check "the original stays" test -f "$HOME/.basic-memory/config.json"

case_start "project scope: gitignore is handled without touching history"
git -C "$T/proj" init -q
printf 'node_modules/\n.serena/\n' >"$T/proj/.gitignore"
mkdir -p "$T/proj/.rtk" && echo x >"$T/proj/.rtk/f" && git -C "$T/proj" add -f .rtk/f
dk install serena rtk beads --project "$T/proj" >"$T/out.txt" 2>&1 || true
dk install beads --project "$T/proj" --claude >"$T/out2.txt" 2>&1
check "an already ignored path is not added twice" test "$(grep -c '^\.serena/$' "$T/proj/.gitignore")" = "1"
check "a tracked path is left alone with a hint" grep -q 'git rm -r --cached .rtk/' "$T/out.txt"
check ".beads is ignored through the managed block" git -C "$T/proj" check-ignore -q .beads/x
check "the user's lines survive" grep -q '^node_modules/$' "$T/proj/.gitignore"
check "claude project entry written" jq -e '.mcpServers.beads' "$T/proj/.mcp.json"
before="$(cat "$T/proj/.gitignore")"
dk install beads --project "$T/proj" >/dev/null 2>&1
check "second run leaves .gitignore alone" test "$before" = "$(cat "$T/proj/.gitignore")"
dk uninstall beads --project "$T/proj" --claude --keep-tool >/dev/null 2>&1
check "uninstall drops the managed block" test -z "$(grep 'devkit (managed)' "$T/proj/.gitignore" || true)"
check "uninstall drops the project entry" jq -e '.mcpServers | has("beads") | not' "$T/proj/.mcp.json"

case_start "a project that is not a git repository is fine"
mkdir -p "$T/plain"
dk install beads --project "$T/plain" >"$T/out.txt" 2>&1
check "it says .gitignore was left alone" grep -q 'not a git repository' "$T/out.txt"
check "no .gitignore was created" test ! -e "$T/plain/.gitignore"

case_start "doctor reports problems with a fix and the right exit code"
dk install basic-memory --opencode --global >/dev/null 2>&1
code=0
dk doctor basic-memory --opencode >"$T/out.txt" 2>&1 || code=$?
check "all good exits 0" test "$code" = "0"
rm "$XDG_CONFIG_HOME/opencode/opencode.json"
code=0
dk doctor basic-memory --opencode >"$T/out.txt" 2>&1 || code=$?
check "a missing entry exits 1" test "$code" = "1"
check "the hint names the fix" grep -q 'devkit install basic-memory --opencode' "$T/out.txt"
code=0
dk doctor basic-memory --claude >"$T/out.txt" 2>&1 || code=$?
check "an agent that was not configured exits 1" test "$code" = "1"
rm "$STUBS/serena"
code=0
dk doctor serena >"$T/out.txt" 2>&1 || code=$?
check "a missing tool exits 2" test "$code" = "2"
make_stub serena
check "doctor --json is valid JSON" bash -c "'$DEVKIT' doctor basic-memory --json 2>/dev/null | jq -e 'type == \"array\"'"

case_start "list and argument errors"
check "list --json names every pack" bash -c "'$DEVKIT' list --json | jq -e 'length == 6'"
dk list >/dev/null 2>&1
check "list and doctor on a fresh box create nothing in the devkit home" bash -c "dk() { '$DEVKIT' \"\$@\"; }; dk doctor >/dev/null 2>&1; test ! -e '$DEVKIT_HOME/serena' -a ! -e '$DEVKIT_HOME/basic-memory'"
check_not "--project with 'all' is refused" dk install all --project "$T/proj"
check_not "--project without a pack is refused" dk install --project "$T/proj"
check_not "an unknown pack is refused" dk install nope
check_not "a missing project folder is refused" dk install beads --project "$T/missing"
check_not "an unknown flag is refused" dk install beads --nope
check "help works" dk help
check "version works" dk --version

case_start "ctx delegates to context-mode's own setup, and --lang is stored"
dk install ctx --claude --global --lang tr >/dev/null 2>&1
check "setup ran for claude-code" grep -q 'context-mode setup --agents claude-code' "$STUB_LOG"
check "no MCP entry was written by devkit for ctx" test ! -e "$HOME/.claude.json"
check "the language is stored" jq -e '.lang == "tr"' "$DEVKIT_HOME/config.json"
dk uninstall ctx --claude --keep-tool >/dev/null 2>&1
check "uninstall runs the tool's own removal" grep -q 'context-mode setup --remove' "$STUB_LOG"
check "state is empty again" jq -e '.managed | length == 0' "$DEVKIT_HOME/state.json"
check_not "an unsupported language is refused" dk install rtk --lang de
dk install ctx --opencode --claude --codex --global >/dev/null 2>&1
dk uninstall ctx --keep-tool >/dev/null 2>&1
check "uninstall handles every agent even when the tool reads stdin" jq -e '.managed | length == 0' "$DEVKIT_HOME/state.json"
check "setup --remove ran once per agent" test "$(grep -c 'context-mode setup --remove' "$STUB_LOG")" = "4"

case_start "bd init runs inside the project, and probes use the data folder"
git -C "$T/proj" init -q
dk install beads --project "$T/proj" >/dev/null 2>&1
check "bd init ran with the project as its working directory" grep -q "bd init .*(cwd=$(cd "$T/proj" && pwd -P)" "$STUB_LOG"
dk install serena --opencode --global >/dev/null 2>&1
dk install serena --opencode --global >/dev/null 2>&1
check "version probes run with SERENA_HOME set" grep -q "serena --version (cwd=.*serena_home=$DEVKIT_HOME/serena" "$STUB_LOG"

case_start "serena needs a scope; rtk has no agent config"
dk install serena --opencode >"$T/out.txt" 2>&1
check "serena asks for --project or --global" grep -q 'project-scoped' "$T/out.txt"
check "nothing was written for opencode" test ! -e "$XDG_CONFIG_HOME/opencode/opencode.json"
dk install rtk --opencode --global >"$T/out.txt" 2>&1
check "rtk reports that it has no MCP server" grep -q 'no MCP server' "$T/out.txt"

case_start "plugins: OpenCode entries, an older entry is never loaded twice, --migrate switches"
OCD="$XDG_CONFIG_HOME/opencode"
mkdir -p "$OCD"
printf '{"plugins":["file:///old/place/opencode-ssh-manager","file:///keep/mine"]}\n' >"$OCD/opencode.json"
printf '{"plugins":["file:///old/place/agents-sidebar"]}\n' >"$OCD/cli.json"
dk install plugins --opencode --global >"$T/out.txt" 2>&1
check "an older entry is reported and left in place" grep -q 'already configured from an older folder' "$T/out.txt"
check "server plugin is listed once under devkit" jq -e --arg d "file://$DEVKIT_HOME/plugins/opencode/usage-sidebar" '.plugins | index($d)' "$OCD/opencode.json"
check "the older ssh-manager entry is untouched" jq -e '.plugins | index("file:///old/place/opencode-ssh-manager")' "$OCD/opencode.json"
check "ssh-manager is not added a second time" jq -e '[.plugins[] | select(contains("ssh-manager"))] | length == 1' "$OCD/opencode.json"
check "terminal UI plugins go to cli.json" jq -e '.plugins | length == 6' "$OCD/cli.json"
check "plugin files are copied without node_modules" bash -c "test -f '$DEVKIT_HOME/plugins/opencode/usage-sidebar/package.json' && test ! -d '$DEVKIT_HOME/plugins/opencode/ssh-sidebar/node_modules'"
check "dependencies are installed for plugins that need them" grep -q 'npm ci' "$STUB_LOG"
before="$(snapshot)"
dk install plugins --opencode --global >/dev/null 2>&1
check "a second install changes nothing" test "$before" = "$(snapshot)"
dk install plugins --opencode --global --migrate >/dev/null 2>&1
check "--migrate replaces the older entries" jq -e '([.plugins[] | select(contains("/old/place"))] | length == 0) and (.plugins | index("file:///keep/mine"))' "$OCD/opencode.json"
check "--migrate moves ssh-manager and agents-sidebar to devkit" bash -c "jq -e --arg d 'file://$DEVKIT_HOME/plugins/opencode/ssh-manager' '.plugins | index(\$d)' '$OCD/opencode.json' && jq -e '[.plugins[] | select(contains(\"/old/place\"))] | length == 0' '$OCD/cli.json'"
dk uninstall plugins --opencode --yes --keep-tool >/dev/null 2>&1
check "uninstall removes only devkit's plugin entries" jq -e '.plugins == ["file:///keep/mine"]' "$OCD/opencode.json"
check "uninstall removes the copies" test ! -d "$DEVKIT_HOME/plugins/opencode"

case_start "plugins: Claude Code install, language option, uninstall; project scope is refused"
dk install plugins --claude --global --lang tr >"$T/out.txt" 2>&1
for p in mask task-tracker token-saver; do check "claude plugin install $p" grep -q "claude plugin install $p@" "$STUB_LOG"; done
check "the language is set as a plugin option" grep -q 'claude plugin configure mask@' "$STUB_LOG"
check "the plugin is copied to the devkit home" test -f "$DEVKIT_HOME/plugins/claude/mask/.claude-plugin/plugin.json"
dk uninstall plugins --claude --yes --keep-tool >/dev/null 2>&1
check "claude plugin uninstall ran" grep -q 'claude plugin uninstall mask@' "$STUB_LOG"
dk install plugins --opencode --project "$T/proj" >"$T/out.txt" 2>&1
check "per-project plugins are refused with a reason" grep -q 'not per project' "$T/out.txt"

case_start "plugins: the registry matches the plugin folders, list shows every plugin"
dk list plugins --json >"$T/list.json"
want="$(find "$ROOT/../plugins/opencode" "$ROOT/../plugins/claude" "$ROOT/../plugins/codex" -mindepth 1 -maxdepth 1 -type d -exec basename {} \; | LC_ALL=C sort -u | tr '\n' ' ')"
got="$(jq -r '[.[] | select(.kind != "setting") | .plugin] | unique | sort | join(" ")' "$T/list.json")"
check "every plugin folder is in the registry, and nothing else (settings such as statusline have no folder)" test "$want" = "$got "
check "the status line is listed for claude and codex" jq -e '[.[] | select(.plugin == "statusline") | .agent] | sort == ["claude","codex"]' "$T/list.json"
check "nothing is installed yet" jq -e 'all(.[]; .status == "not installed")' "$T/list.json"
dk list plugins --claude >"$T/out.txt" 2>&1
check "the text list can be limited to one agent" bash -c "grep -q token-saver '$T/out.txt' && ! grep -q usage-sidebar '$T/out.txt'"

case_start "plugins: install by name and --skip; a skipped plugin stays out until named"
OCD="$XDG_CONFIG_HOME/opencode"
dk install plugins ssh-sidebar --opencode --global >"$T/out.txt" 2>&1
check "only the named plugin is listed" jq -e '.plugins == ["file://'"$DEVKIT_HOME"'/plugins/opencode/ssh-sidebar"]' "$OCD/cli.json"
check "the others are not copied" test ! -d "$DEVKIT_HOME/plugins/opencode/usage-sidebar"
dk install plugins --opencode --global --skip agents-sidebar,usage-sidebar >"$T/out.txt" 2>&1
check "a skipped terminal plugin is left out" jq -e '[.plugins[] | select(contains("agents-sidebar"))] | length == 0' "$OCD/cli.json"
check "a skipped server plugin is left out" jq -e '[.plugins[] | select(contains("usage-sidebar"))] | length == 0' "$OCD/opencode.json"
check "the rest are installed" jq -e '(.plugins | length) == 5' "$OCD/cli.json"
check "the skip is recorded" jq -e '.plugins.opencode["agents-sidebar"] == "skipped"' "$DEVKIT_HOME/state.json"
dk install plugins --opencode --global >"$T/out.txt" 2>&1
check "a plain install does not bring it back" jq -e '[.plugins[] | select(contains("agents-sidebar"))] | length == 0' "$OCD/cli.json"
check "it says how to install it" grep -q 'was skipped earlier' "$T/out.txt"
check "doctor accepts a skipped plugin" dk doctor plugins --opencode
dk install plugins agents-sidebar --opencode --global >/dev/null 2>&1
check "naming it installs it" jq -e '[.plugins[] | select(contains("agents-sidebar"))] | length == 1' "$OCD/cli.json"
check "and clears the skip" jq -e '(.plugins.opencode // {}) | has("agents-sidebar") | not' "$DEVKIT_HOME/state.json"

case_start "plugins: disable and enable for OpenCode"
OCD="$XDG_CONFIG_HOME/opencode"
mkdir -p "$OCD"
printf '{"plugins":["file:///keep/mine"]}\n' >"$OCD/cli.json"
dk install plugins --opencode --global >/dev/null 2>&1
before="$(snapshot)"
dk disable plugins ssh-sidebar --opencode --dry-run >"$T/out.txt" 2>&1
check "a dry run changes nothing" test "$before" = "$(snapshot)"
dk disable plugins ssh-sidebar --opencode >"$T/out.txt" 2>&1
check "disable takes the plugin out of the config" jq -e '[.plugins[] | select(contains("ssh-sidebar"))] | length == 0' "$OCD/cli.json"
check "the other plugins and the user's own entry stay" jq -e '(.plugins | length) == 6 and (.plugins | index("file:///keep/mine"))' "$OCD/cli.json"
check "the copy stays" test -d "$DEVKIT_HOME/plugins/opencode/ssh-sidebar"
check "the state says disabled" jq -e '.plugins.opencode["ssh-sidebar"] == "disabled"' "$DEVKIT_HOME/state.json"
dk install plugins --opencode --global >"$T/out.txt" 2>&1
check "install does not turn it back on" jq -e '[.plugins[] | select(contains("ssh-sidebar"))] | length == 0' "$OCD/cli.json"
check "install says how to enable it" grep -q 'devkit enable plugins ssh-sidebar' "$T/out.txt"
dk doctor plugins --opencode >"$T/out.txt" 2>&1
check "doctor reports it as disabled, not as a problem" grep -q 'ssh-sidebar is disabled' "$T/out.txt"
dk list plugins --opencode >"$T/out.txt" 2>&1
check "list shows it as disabled" grep -qE 'ssh-sidebar +disabled' "$T/out.txt"
dk enable plugins ssh-sidebar --opencode >/dev/null 2>&1
check "enable puts it back" jq -e '[.plugins[] | select(contains("ssh-sidebar"))] | length == 1' "$OCD/cli.json"
check "and clears the state" jq -e '(.plugins.opencode // {}) | has("ssh-sidebar") | not' "$DEVKIT_HOME/state.json"
dk disable plugins all --opencode >/dev/null 2>&1
check "disable all empties both OpenCode files of devkit's plugins" bash -c "jq -e '.plugins == [\"file:///keep/mine\"]' '$OCD/cli.json' && jq -e '.plugins == []' '$OCD/opencode.json'"
check "disable all also covers a plugin that was never touched" jq -e '.plugins.opencode | length == 9' "$DEVKIT_HOME/state.json"
dk enable plugins all --opencode >/dev/null 2>&1
check "enable all brings every plugin back" bash -c "jq -e '.plugins | length == 7' '$OCD/cli.json' && jq -e '.plugins | length == 3' '$OCD/opencode.json'"
check "doctor is clean again" dk doctor plugins --opencode

case_start "plugins: disable and enable for Claude Code, with or without an agent flag"
dk install plugins --claude --global >/dev/null 2>&1
dk disable plugins token-saver --claude >"$T/out.txt" 2>&1
check "claude plugin disable ran" grep -q 'claude plugin disable token-saver@' "$STUB_LOG"
check "the state says disabled" jq -e '.plugins.claude["token-saver"] == "disabled"' "$DEVKIT_HOME/state.json"
: >"$STUB_LOG"
dk install plugins --claude --global >/dev/null 2>&1
check "a later install leaves it disabled" grep -q 'claude plugin disable token-saver@' "$STUB_LOG"
check "doctor accepts a disabled Claude plugin" bash -c "'$DEVKIT' doctor plugins token-saver --claude 2>&1 | grep -q 'token-saver is disabled'"
dk enable plugins token-saver --claude >/dev/null 2>&1
check "claude plugin enable ran" grep -q 'claude plugin enable token-saver@' "$STUB_LOG"
check "the state is clear" jq -e '(.plugins.claude // {}) | has("token-saver") | not' "$DEVKIT_HOME/state.json"
: >"$STUB_LOG"
dk disable mask >"$T/out.txt" 2>&1
check "a plugin name alone works for every agent that has it" grep -q 'claude plugin disable mask@' "$STUB_LOG"
check "and says nothing about agents that do not" test ! -s "$T/out.txt" -o -z "$(grep -i 'has no plugin' "$T/out.txt" || true)"

case_start "plugins: mistakes are refused with a reason"
check_not "an unknown plugin" dk disable plugins nope
dk disable plugins nope >"$T/out.txt" 2>&1 || true
check "the error lists the plugins" grep -q 'unknown pack or plugin: nope' "$T/out.txt"
check_not "disable without names" dk disable plugins
check_not "--skip with an unknown plugin" dk install plugins --skip nope
check_not "--skip outside install" dk uninstall plugins --skip mask
check_not "enable on a tool pack" dk enable serena
check_not "all together with names" dk disable plugins all mask
dk disable mask --opencode >"$T/out.txt" 2>&1
check "an agent without that plugin is named in a warning" grep -q 'opencode has no plugin named mask' "$T/out.txt"
dk disable plugins all --codex >"$T/out.txt" 2>&1
check "codex has only the status line, and it is not installed" grep -q 'statusline is not installed' "$T/out.txt"
dk disable ssh-sidebar --opencode >"$T/out.txt" 2>&1
check "a plugin that is not installed is reported" grep -q 'not installed' "$T/out.txt"

case_start "plugins: uninstall one plugin, or all of an agent's plugins"
OCD="$XDG_CONFIG_HOME/opencode"
dk install plugins --opencode --global >/dev/null 2>&1
dk disable plugins ssh-sidebar --opencode >/dev/null 2>&1
dk uninstall plugins ssh-sidebar worktree-sidebar --opencode --yes >"$T/out.txt" 2>&1
check "the named plugins are gone from the config" jq -e '(.plugins | length) == 4' "$OCD/cli.json"
check "their copies are gone" test ! -d "$DEVKIT_HOME/plugins/opencode/ssh-sidebar" -a ! -d "$DEVKIT_HOME/plugins/opencode/worktree-sidebar"
check "the other copies stay" test -d "$DEVKIT_HOME/plugins/opencode/usage-sidebar"
check "the disabled state of a removed plugin is dropped" jq -e '(.plugins.opencode // {}) | has("ssh-sidebar") | not' "$DEVKIT_HOME/state.json"
check "devkit still records the OpenCode setup" jq -e '(.managed | length) == 1' "$DEVKIT_HOME/state.json"
dk uninstall plugins --opencode --yes >/dev/null 2>&1
check "uninstalling the rest removes the record" jq -e '.managed | length == 0' "$DEVKIT_HOME/state.json"
check "and every plugin state" jq -e '(.plugins.opencode // {}) | length == 0' "$DEVKIT_HOME/state.json"
dk uninstall plugins mask --opencode --yes >"$T/out.txt" 2>&1
check "uninstalling a plugin the agent does not have is harmless" test -f "$DEVKIT_HOME/state.json"

case_start "ctx needs a recent Node: clear message, no failing setup, doctor shows it"
export STUB_NODE_VERSION=22.24.0
dk install ctx --opencode --global >"$T/out.txt" 2>&1
check "the message names both versions and the fix" grep -q 'needs Node 24.15.0 or newer; this machine has 22.24.0.*nvm install 24' "$T/out.txt"
check "the agent setup is skipped, not run and failed" bash -c "grep -q 'setup skipped' '$T/out.txt' && ! grep -q 'context-mode setup --agents' '$STUB_LOG'"
check_not "no cryptic 'setup failed' warning" grep -q 'setup for opencode failed' "$T/out.txt"
code=0
dk doctor ctx >"$T/out.txt" 2>&1 || code=$?
check "doctor warns about the old Node" grep -q 'node 22.24.0 is too old' "$T/out.txt"
check "doctor exits 1" test "$code" = "1"
export STUB_NODE_VERSION=24.15.0
dk install ctx --opencode --global >/dev/null 2>&1
check "with a new enough Node the setup runs" grep -q 'context-mode setup --agents opencode' "$STUB_LOG"
check "doctor is happy about Node 24.15.0" bash -c "'$DEVKIT' doctor ctx 2>&1 | grep -q 'node 24.15.0 (context-mode needs'"
export STUB_NODE_VERSION=24.9.9
check "24.9.9 is too old (versions compare number by number)" bash -c "'$DEVKIT' doctor ctx 2>&1 | grep -q 'too old'"
export STUB_NODE_VERSION=24.100.0
check "24.100.0 is new enough" bash -c "'$DEVKIT' doctor ctx 2>&1 | grep -q 'node 24.100.0 (context-mode needs'"
unset STUB_NODE_VERSION

case_start "backups: listed, restored, and only the newest 10 per file are kept"
BF="$T/bk/settings.json"
mkdir -p "$T/bk"
rm -rf "$DEVKIT_HOME/backups"
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13; do
  printf '{"v":%s}\n' "$i" >"$BF"
  # shellcheck source=/dev/null
  (. "$ROOT/lib/common.sh" && . "$ROOT/lib/backups.sh" && backup_file "$BF")
done
check "13 backups in the same second do not overwrite each other, and 10 are kept" bash -c "[ \"\$(ls '$DEVKIT_HOME/backups' | grep -vc origin)\" = 10 ]"
dk backups >"$T/out.txt" 2>&1
check "list names the original file" grep -q "$BF" "$T/out.txt"
dk backups list --json >"$T/out.json" 2>&1
check "list --json has 10 rows" jq -e 'length == 10 and (.[0].original | endswith("settings.json"))' "$T/out.json"
newest="$(find "$DEVKIT_HOME/backups" -type f ! -name '*.origin' | sort | tail -n 1)"
check "the oldest 3 were pruned (the newest backup holds v13)" grep -q '"v":13' "$newest"
oldest="$(find "$DEVKIT_HOME/backups" -type f ! -name '*.origin' | sort | head -n 1)"
check "the oldest kept backup holds v4" grep -q '"v":4' "$oldest"
printf '{"v":"broken"}\n' >"$BF"
dk restore "$BF" --yes >"$T/out.txt" 2>&1
check "restore by original path puts back the newest backup" grep -q '"v":13' "$BF"
dk restore "$BF" --dry-run >/dev/null 2>&1
check "restore --dry-run changes nothing" grep -q '"v":13' "$BF"
name="$(dk backups list --json 2>/dev/null | jq -r '.[0].backup')"
dk restore "$name" --to "$T/bk/other.json" --yes >/dev/null 2>&1
check "restore by name with --to writes elsewhere" test -f "$T/bk/other.json"
code=0
dk restore 19990101 --yes >"$T/out.txt" 2>&1 || code=$?
check "an unknown reference fails with a hint" bash -c "[ '$code' != 0 ] && grep -q 'devkit backups list' '$T/out.txt'"
rm -rf "$DEVKIT_HOME/backups"
dk backups >"$T/out.txt" 2>&1
check "no backups says so" grep -q 'no backups yet' "$T/out.txt"

case_start "lock: a second run that writes is refused, a stale lock is taken over, reading is always allowed"
mkdir -p "$DEVKIT_HOME/.lock"
sleep 30 &
holder=$!
echo "$holder" >"$DEVKIT_HOME/.lock/pid"
code=0
dk install basic-memory >"$T/out.txt" 2>&1 || code=$?
check "install is refused while another run holds the lock" bash -c "[ '$code' != 0 ] && grep -q 'another devkit run' '$T/out.txt'"
check "the lock of the other run is left alone" test -d "$DEVKIT_HOME/.lock"
dk install basic-memory --dry-run >"$T/out.txt" 2>&1
check "--dry-run does not need the lock" grep -q 'basic-memory' "$T/out.txt"
dk list >/dev/null 2>&1
check "list does not need the lock" true
dk doctor basic-memory >/dev/null 2>&1 || true
check "doctor without --fix does not need the lock" test -d "$DEVKIT_HOME/.lock"
code=0
dk restore 20000101 --yes >"$T/out.txt" 2>&1 || code=$?
kill "$holder" 2>/dev/null || true
wait "$holder" 2>/dev/null || true
dk install basic-memory >"$T/out.txt" 2>&1
check "a lock whose run is gone is taken over" grep -q 'basic-memory' "$T/out.txt"
check "the lock is released when the run ends" bash -c "[ ! -e '$DEVKIT_HOME/.lock' ]"

case_start "install.sh and self-update: install a release, update it, keep one to roll back to"
mkrelease() { # version: a release archive built from this checkout, with that VERSION
  local v="$1" d="$T/rel/ai-dev-kit-$1"
  rm -rf "$d"
  mkdir -p "$d"
  cp -R "$ROOT" "$d/devkit"
  cp "$ROOT/../install.sh" "$d/install.sh"
  rm -rf "$d/devkit/test"
  printf '%s\n' "$v" >"$d/devkit/VERSION"
  (cd "$T/rel" && tar -czf "$T/rel/$v.tar.gz" "ai-dev-kit-$v")
}
mkrelease 1.0.0
mkrelease 1.1.0
mkrelease 1.2.0
INST="$T/inst"
BIN="$T/instbin"
installsh() { DEVKIT_HOME="$INST" DEVKIT_BIN_DIR="$BIN" DEVKIT_LATEST_TAG="$1" DEVKIT_ARCHIVE_URL="file://$T/rel/${1#v}.tar.gz" bash "$ROOT/../install.sh" "${@:2}"; }
installsh v1.0.0 >"$T/out.txt" 2>&1
check "install.sh unpacks the release and links devkit" bash -c "[ -L '$BIN/devkit' ] && '$BIN/devkit' --version | grep -q 'devkit 1.0.0'"
check "install.sh ships with the release, so self-update can run it" test -f "$INST/ai-dev-kit/current/install.sh"
installsh v1.0.0 >"$T/out.txt" 2>&1
check "running it again with the same release does nothing" grep -q 'nothing to do' "$T/out.txt"
installsh v1.0.0 --check >"$T/out.txt" 2>&1
check "--check says the installed one is the newest" grep -q 'is the newest release' "$T/out.txt"
installsh v1.1.0 --check >"$T/out.txt" 2>&1
check "--check says an update is available" grep -q 'v1.1.0 is available' "$T/out.txt"
DEVKIT_HOME="$INST" DEVKIT_BIN_DIR="$BIN" DEVKIT_LATEST_TAG=v1.1.0 DEVKIT_ARCHIVE_URL="file://$T/rel/1.1.0.tar.gz" "$BIN/devkit" self-update >"$T/out.txt" 2>&1
check "devkit self-update installs the newer release" bash -c "'$BIN/devkit' --version | grep -q 'devkit 1.1.0'"
installsh v1.2.0 >/dev/null 2>&1
check "only the current and the previous release are kept" bash -c "[ ! -d '$INST/ai-dev-kit/v1.0.0' ] && [ -d '$INST/ai-dev-kit/v1.1.0' ] && [ -d '$INST/ai-dev-kit/v1.2.0' ]"
code=0
installsh 'v1;rm' >"$T/out.txt" 2>&1 || code=$?
check "a tag with odd characters is refused" bash -c "[ '$code' != 0 ] && grep -q 'not a release tag' '$T/out.txt'"
code=0
DEVKIT_HOME="$INST" DEVKIT_BIN_DIR="$BIN" DEVKIT_LATEST_TAG=v9.9.9 DEVKIT_ARCHIVE_URL="file://$T/rel/missing.tar.gz" bash "$ROOT/../install.sh" >"$T/out.txt" 2>&1 || code=$?
check "a failed download fails and leaves the working release in place" bash -c "[ '$code' != 0 ] && '$BIN/devkit' --version | grep -q 'devkit 1.2.0'"
mkdir -p "$T/ownbin"
printf '#!/bin/sh\n' >"$T/ownbin/devkit"
DEVKIT_HOME="$INST" DEVKIT_BIN_DIR="$T/ownbin" DEVKIT_LATEST_TAG=v1.2.0 DEVKIT_ARCHIVE_URL="file://$T/rel/1.2.0.tar.gz" bash "$ROOT/../install.sh" >"$T/out.txt" 2>&1
check "a devkit file that is not a link is left alone" bash -c "[ ! -L '$T/ownbin/devkit' ] && grep -q 'left alone' '$T/out.txt'"
code=0
dk self-update >"$T/out.txt" 2>&1 || code=$?
check "self-update refuses to run from a git checkout" bash -c "[ '$code' != 0 ] && grep -q 'git checkout' '$T/out.txt'"

case_start "statusline: Claude settings.json, written once, the user's own kept, restored on uninstall"
CS="$HOME/.claude/settings.json"
unset STUB_NODE_VERSION
dk install plugins statusline --claude --global >"$T/out.txt" 2>&1
check "the status line is set for Claude" jq -e '.statusLine.type == "command" and (.statusLine.command | endswith("/plugins/claude/statusline/claude-statusline.ts"))' "$CS"
check "it runs a copy of devkit's own" test -f "$DEVKIT_HOME/plugins/claude/statusline/claude-line.ts"
check "the copy has no dependencies folder" test ! -d "$DEVKIT_HOME/plugins/claude/statusline/node_modules"
check "it is recorded" jq -e '.statusline.claude.previous == null' "$DEVKIT_HOME/state.json"
dk list plugins --claude >"$T/out.txt" 2>&1
check "list shows it" grep -q 'statusline *installed' "$T/out.txt"
before="$(cat "$CS")"
dk install plugins statusline --claude --global >/dev/null 2>&1
check "a second install changes nothing" test "$before" = "$(cat "$CS")"
check "doctor is happy" bash -c "'$DEVKIT' doctor plugins --claude 2>&1 | grep -q 'claude: status line is set by devkit'"
dk disable plugins statusline --claude >/dev/null 2>&1
check "disable takes the setting out" jq -e 'has("statusLine") | not' "$CS"
dk install plugins --claude --global >/dev/null 2>&1
check "a plain install does not bring a disabled status line back" jq -e 'has("statusLine") | not' "$CS"
dk enable plugins statusline --claude >/dev/null 2>&1
check "enable puts it back" jq -e '.statusLine.command | endswith("claude-statusline.ts")' "$CS"
dk uninstall plugins statusline --claude --yes >/dev/null 2>&1
check "uninstall removes the setting and the copy" bash -c "! jq -e 'has(\"statusLine\")' '$CS' >/dev/null && [ ! -d '$DEVKIT_HOME/plugins/claude/statusline' ]"
jq '.statusLine = {type:"command", command:"/mine/own-line.sh"}' "$CS" >"$T/s.json" && mv "$T/s.json" "$CS"
dk install plugins statusline --claude --global >"$T/out.txt" 2>&1
check "your own statusLine is left alone" jq -e '.statusLine.command == "/mine/own-line.sh"' "$CS"
check "and the warning says how to switch" grep -q 'statusline --claude --force' "$T/out.txt"
check "doctor says the setting is yours" bash -c "'$DEVKIT' doctor plugins --claude 2>&1 | grep -q 'your own status line is kept'"
dk install plugins statusline --claude --global --force >/dev/null 2>&1
check "--force replaces it" jq -e '.statusLine.command | endswith("claude-statusline.ts")' "$CS"
check "and remembers yours" jq -e '.statusline.claude.previous.command == "/mine/own-line.sh"' "$DEVKIT_HOME/state.json"
dk uninstall plugins statusline --claude --yes >/dev/null 2>&1
check "uninstall puts your statusLine back" jq -e '.statusLine.command == "/mine/own-line.sh"' "$CS"
jq 'del(.statusLine)' "$CS" >"$T/s.json" && mv "$T/s.json" "$CS"
export STUB_NODE_VERSION=22.24.0
dk install plugins statusline --claude --global >"$T/out.txt" 2>&1
check "an old Node: nothing is written, and the message says why" bash -c "! jq -e 'has(\"statusLine\")' '$CS' >/dev/null && grep -q 'needs Node 24' '$T/out.txt'"
unset STUB_NODE_VERSION
dk install plugins --claude --global --skip statusline >/dev/null 2>&1
check "--skip leaves the status line out" jq -e 'has("statusLine") | not' "$CS"

case_start "statusline: Codex config.toml, a managed block, the user's own kept, restored byte for byte"
CT="$HOME/.codex/config.toml"
mkdir -p "$HOME/.codex"
dk install plugins statusline --codex --global >"$T/out.txt" 2>&1
check "a new config gets a [tui] table with the items" grep -q 'status_line = \["model-with-reasoning","context-remaining","five-hour-limit","weekly-limit","git-branch"\]' "$CT"
check "inside devkit's markers" bash -c "grep -q '# >>> devkit:statusline >>>' '$CT' && grep -q '# <<< devkit:statusline <<<' '$CT'"
dk install plugins statusline --codex --global >/dev/null 2>&1
check "a second install does not duplicate it" bash -c "[ \"\$(grep -c 'status_line =' '$CT')\" = 1 ]"
dk uninstall plugins statusline --codex --yes >/dev/null 2>&1
check "uninstall removes the block" bash -c "! grep -q 'status_line' '$CT'"
printf 'model = "gpt-x"\n\n[tui]\ntheme = "dark"\n\n[mcp_servers.a]\ncommand = "x"\n' >"$CT"
cp "$CT" "$T/codex.orig"
dk install plugins statusline --codex --global >/dev/null 2>&1
check "an existing [tui] table gets the key under its header" bash -c "awk '/^\\[tui\\]/{f=1;next} f&&/status_line/{print \"ok\"; exit}' '$CT' | grep -q ok"
check "its other keys stay" grep -q 'theme = "dark"' "$CT"
check "no second [tui] table" bash -c "[ \"\$(grep -c '^\\[tui\\]' '$CT')\" = 1 ]"
dk uninstall plugins statusline --codex --yes >/dev/null 2>&1
check "uninstall gives back the file as it was" cmp "$CT" "$T/codex.orig"
printf '[tui]\nstatus_line = ["model"]\n' >"$CT"
cp "$CT" "$T/codex.orig"
dk install plugins statusline --codex --global >"$T/out.txt" 2>&1
check "your own status_line is left alone" cmp "$CT" "$T/codex.orig"
check "and the warning says how to switch" grep -q 'statusline --codex --force' "$T/out.txt"
dk install plugins statusline --codex --global --force >/dev/null 2>&1
check "--force comments yours out and writes devkit's" bash -c "grep -q '^#devkit-replaced# status_line = \\[\"model\"\\]' '$CT' && grep -q 'five-hour-limit' '$CT'"
dk uninstall plugins statusline --codex --yes >/dev/null 2>&1
check "uninstall restores yours exactly" cmp "$CT" "$T/codex.orig"

case_start "doctor finds config entries that point at missing paths, and says how to fix them"
OCD="$XDG_CONFIG_HOME/opencode"
mkdir -p "$OCD" "$HOME/.claude" "$HOME/.codex" "$T/there"
touch "$T/there/tool"
chmod +x "$T/there/tool"
cat >"$OCD/opencode.json" <<EOF
{"plugins":["file:///gone/place/opencode-ssh-manager","file://$T/there"],
 "mcp":{"old-server":{"type":"local","command":["/gone/bin/old"]},
        "fine":{"type":"local","command":["npx","-y","something"]},
        "kept":{"type":"local","command":["$T/there/tool"]}}}
EOF
printf '{"plugins":["file:///gone/place/agents-sidebar"]}\n' >"$OCD/cli.json"
printf '{"mcpServers":{"mine":{"type":"stdio","command":"/gone/bin/mine","args":[]}}}\n' >"$HOME/.claude.json"
cat >"$HOME/.claude/settings.json" <<EOF
{"statusLine":{"type":"command","command":"node /gone/statusline.js --home \$HOME/x $T/there/tool"},
 "extraKnownMarketplaces":{"mask-marketplace":{"source":{"source":"directory","path":"/gone/mask"}},
                           "other":{"source":{"source":"github","repo":"someone/else"}}}}
EOF
printf '[mcp_servers.old]\ncommand = "/gone/codex-tool"\nargs = []\n\n[mcp_servers.fine]\ncommand = "npx"\nargs = ["x"]\n' >"$HOME/.codex/config.toml"
code=0
dk doctor >"$T/out.txt" 2>&1 || code=$?
check "a full doctor exits 1 (warnings)" test "$code" = "1"
check "a missing OpenCode plugin is named, with the migrate fix" grep -q 'opencode: plugin entry opencode-ssh-manager points at /gone/place/opencode-ssh-manager, which does not exist.*devkit install plugins ssh-manager --opencode --migrate' "$T/out.txt"
check "also in cli.json" grep -q 'plugin entry agents-sidebar points at /gone/place/agents-sidebar' "$T/out.txt"
check "a missing MCP command that devkit did not write gets a manual hint" grep -q 'MCP server old-server starts /gone/bin/old.*fix or remove the server old-server' "$T/out.txt"
check "the Claude MCP server" grep -q 'claude: MCP server mine starts /gone/bin/mine' "$T/out.txt"
check "the Claude statusLine script" grep -q 'the statusLine command uses /gone/statusline.js.*edit statusLine' "$T/out.txt"
check "the Claude marketplace folder, with the migrate fix" grep -q 'marketplace mask-marketplace is at /gone/mask.*devkit install plugins mask --claude --migrate' "$T/out.txt"
check "the Codex server" grep -q 'codex: MCP server old starts /gone/codex-tool' "$T/out.txt"
check_not "bare commands (npx) are not checked" grep -q 'npx' "$T/out.txt"
check_not "paths with \$VARS are not checked" grep -q 'HOME/x' "$T/out.txt"
check_not "paths that exist are not reported" grep -q "$T/there" "$T/out.txt"
check_not "a github marketplace is not a path" grep -q 'someone/else' "$T/out.txt"
dk doctor --json >"$T/out.json" 2>&1 || true
check "--json carries the rows under the paths pack" jq -e '[.[] | select(.pack == "paths" and .level == "WARN")] | length == 7' "$T/out.json"
dk doctor --opencode >"$T/out.txt" 2>&1 || true
check "an agent flag limits the check to that agent" bash -c "grep -q 'opencode: ' '$T/out.txt' && ! grep -q 'claude: \|codex: ' '$T/out.txt'"
dk doctor basic-memory >"$T/out.txt" 2>&1 || true
check_not "naming a pack does not scan the agent files" grep -q 'paths' "$T/out.txt"
dk install basic-memory --opencode --global >/dev/null 2>&1
jq '.mcp["basic-memory"].command[0] = "/gone/bin/basic-memory"' "$OCD/opencode.json" >"$T/oc.json" && mv "$T/oc.json" "$OCD/opencode.json"
dk doctor >"$T/out.txt" 2>&1 || true
check "an entry that devkit wrote is repaired with an install" grep -q 'MCP server basic-memory starts /gone/bin/basic-memory.*devkit install basic-memory --opencode --global' "$T/out.txt"
dk doctor --opencode --fix >"$T/out.txt" 2>&1 || true
check "--fix runs the migrate for the plugin" grep -q 'fix: devkit install plugins ssh-manager --opencode --migrate' "$T/out.txt"
check "the old plugin entry is gone" jq -e '[.plugins[] | select(contains("/gone/place"))] | length == 0' "$OCD/opencode.json"
check "the manual fixes are listed, not run" grep -q 'fix or remove the server old-server' "$T/out.txt"
check "the entry of the user that exists is untouched" jq -e '.mcp.kept.command[0] | endswith("/there/tool")' "$OCD/opencode.json"

case_start "doctor says so when there is nothing to check"
dk doctor --opencode >"$T/out.txt" 2>&1 || true
check "an empty setup is fine" grep -q 'paths  no absolute paths in the agent configs to check' "$T/out.txt"
mkdir -p "$XDG_CONFIG_HOME/opencode"
printf '{"mcp":{"ok":{"type":"local","command":["%s"]}}}\n' "$STUBS/rtk" >"$XDG_CONFIG_HOME/opencode/opencode.json"
dk doctor --opencode >"$T/out.txt" 2>&1 || true
check "a path that exists is counted" grep -q 'all 1 paths in the agent configs exist' "$T/out.txt"

case_start "doctor --fix runs the install it suggests and checks again"
OCD="$XDG_CONFIG_HOME/opencode"
dk install basic-memory plugins --opencode --global >/dev/null 2>&1
jq 'del(.mcp["basic-memory"])' "$OCD/opencode.json" >"$T/oc.json" && mv "$T/oc.json" "$OCD/opencode.json"
rm -f "$OCD/cli.json"
check_not "doctor reports the damage" dk doctor basic-memory plugins --opencode
dk doctor basic-memory plugins --opencode --fix >"$T/out.txt" 2>&1 || true
check "--fix brings the MCP entry back" jq -e '.mcp["basic-memory"]' "$OCD/opencode.json"
check "--fix brings the plugin list back" jq -e '.plugins | length == 6' "$OCD/cli.json"
check "doctor is clean after --fix" dk doctor basic-memory plugins --opencode
check "--fix says what it ran" grep -q 'fix: devkit install' "$T/out.txt"

case_start "install uses the tested versions, --latest does not"
printf '{"basic-memory":"1.2.3","serena":"2.0.0","context-mode":"3.1.4"}\n' >"$T/versions.json"
rm "$STUBS/basic-memory" "$STUBS/serena" "$STUBS/context-mode"
DEVKIT_VERSIONS="$T/versions.json" dk install basic-memory serena ctx --dry-run >"$T/out.txt" 2>&1
check "basic-memory is pinned" grep -q 'uv tool install basic-memory==1.2.3' "$T/out.txt"
check "serena is pinned" grep -q 'serena-agent==2.0.0' "$T/out.txt"
check "context-mode is pinned" grep -q 'npm install -g context-mode@3.1.4' "$T/out.txt"
DEVKIT_VERSIONS="$T/versions.json" dk install basic-memory serena ctx --latest --dry-run >"$T/out.txt" 2>&1
check "--latest installs without a version" grep -qE 'uv tool install basic-memory( |$)' "$T/out.txt"
check "--latest keeps serena on its newest release" grep -q 'serena-agent@latest' "$T/out.txt"
for tool in basic-memory serena context-mode; do make_stub "$tool"; done

case_start "install choices that CI found on a real Mac: a fixed Python for uv tools, bd's install script, a tool that does not start"
rm "$STUBS/basic-memory" "$STUBS/beads-mcp" "$STUBS/bd" "$STUBS/brew"
dk install basic-memory beads --dry-run >"$T/out.txt" 2>&1
check "basic-memory is installed with the fixed Python (uv would take 3.15, which onnxruntime has no wheels for)" grep -q 'uv tool install basic-memory==9.9.9 -p 3.13' "$T/out.txt"
check "beads-mcp too" grep -q 'uv tool install beads-mcp==9.9.9 -p 3.13' "$T/out.txt"
check "bd's npm install allows its own install script (newer npm blocks it, and no binary is downloaded)" grep -q 'npm install -g --allow-scripts=@beads/bd @beads/bd@9.9.9' "$T/out.txt"
check "and drops CI for it (its install script skips the download when CI is set, as on GitHub Actions)" grep -q "env -u CI npm install -g --allow-scripts=@beads/bd" "$T/out.txt"
# a brew that "installs" a bd which cannot start
printf '#!/bin/sh\nprintf "#!/bin/sh\\nexit 1\\n" >"%s/bd"\nchmod +x "%s/bd"\n' "$STUBS" "$STUBS" >"$STUBS/brew"
chmod +x "$STUBS/brew"
dk install beads >"$T/out.txt" 2>&1
check "an installed tool that cannot start is reported" grep -q 'bd was installed but does not start' "$T/out.txt"
for tool in basic-memory beads-mcp bd brew; do make_stub "$tool"; done
dk install beads >"$T/out.txt" 2>&1
check_not "a tool that starts is not reported" grep -q 'does not start' "$T/out.txt"

case_start "doctor warns about an untested version, --update reinstalls it"
printf '{"basic-memory":"1.2.3"}\n' >"$T/versions.json"
export DEVKIT_VERSIONS="$T/versions.json"
dk install basic-memory >"$T/out.txt" 2>&1
check_not "a plain install leaves the tool alone" grep -q 'uv tool install' "$STUB_LOG"
code=0
dk doctor basic-memory >"$T/out.txt" 2>&1 || code=$?
check "an untested version exits 1" test "$code" = "1"
check "the warning names both versions" grep -q 'basic-memory 9.9.9 is not the tested version 1.2.3' "$T/out.txt"
check "the hint is --update" grep -q 'devkit install basic-memory --update' "$T/out.txt"
dk install basic-memory --update --latest >"$T/out.txt" 2>&1
check_not "--update with --latest has no version to move to" grep -q 'uv tool install' "$STUB_LOG"
dk install basic-memory --update >"$T/out.txt" 2>&1
check "--update installs the tested version" grep -q 'uv tool install basic-memory==1.2.3' "$STUB_LOG"
export DEVKIT_VERSIONS="$SANDBOX/versions.json"

case_start "plugins: the Codex plugin goes through a local marketplace"
dk install plugins task-tracker --codex --global >"$T/out.txt" 2>&1
check "the plugin is copied to the devkit folder" test -f "$DEVKIT_HOME/plugins/codex/task-tracker/.codex-plugin/plugin.json"
check "the MCP server path is absolute and points at the copy" jq -e --arg d "$DEVKIT_HOME/plugins/codex/task-tracker/server.ts" '.mcpServers["task-tracker"].args[0] == $d' "$DEVKIT_HOME/plugins/codex/task-tracker/.mcp.json"
check "the marketplace file lists the plugin" jq -e '.name == "devkit" and (.plugins | map(.name) == ["task-tracker"])' "$DEVKIT_HOME/plugins/codex/.agents/plugins/marketplace.json"
check "codex got the marketplace and the plugin" bash -c "grep -q 'codex plugin marketplace add $DEVKIT_HOME/plugins/codex' '$STUB_LOG' && grep -q 'codex plugin add task-tracker@devkit' '$STUB_LOG'"
before="$(snapshot)"
dk install plugins task-tracker --codex --global --dry-run >/dev/null 2>&1
check "a dry run changes nothing" test "$before" = "$(snapshot)"
# from here on codex reports the marketplace and the plugin as there
cat >"$STUBS/codex" <<'EOF'
#!/bin/sh
echo "codex $*" >>"${STUB_LOG:-/dev/null}"
case "$*" in
  "plugin marketplace list") echo "Marketplace devkit" ;;
  "plugin list") echo "task-tracker@devkit  installed  1.0.0" ;;
esac
exit 0
EOF
dk uninstall plugins task-tracker --codex --yes >"$T/out.txt" 2>&1
make_stub codex
check "uninstall takes it out of codex" grep -q 'codex plugin marketplace remove devkit' "$STUB_LOG"
check "and removes the copy" test ! -d "$DEVKIT_HOME/plugins/codex/task-tracker"

case_start "doctor tells what the mask plugin can read"
mask_rows() { # mask_rows <tools that exist...>
  (
    # shellcheck disable=SC1091
    . "$ROOT/lib/common.sh" && . "$ROOT/packs/plugins.sh"
    # shellcheck disable=SC2034
    PACK=plugins
    HAVE_LIST=" $* "
    # shellcheck disable=SC2317
    have() {
      case "$HAVE_LIST" in
        *" $1 "*) return 0 ;;
        *) return 1 ;;
      esac
    }
    # shellcheck disable=SC2317
    os_name() { echo linux; }
    mask_check
  ) 2>&1
}
mask_rows >"$T/out.txt"
check "no python3 is one warning" grep -q 'python3 not found' "$T/out.txt"
mask_rows python3 >"$T/out.txt"
check "no PDF reader is reported" grep -q 'no PDF reader' "$T/out.txt"
check "no OCR reader is reported" grep -q 'no OCR reader' "$T/out.txt"
check "a missing Ollama is not a warning" grep -q 'Ollama not installed' "$T/out.txt"
mask_rows python3 pdftotext tesseract ollama >"$T/out.txt"
check "all readers found: no warning" bash -c "! grep -q 'no PDF\|no OCR\|not found' '$T/out.txt'"

printf '\n%s cases, %s failed checks\n' "$CASES" "$FAILS"
[ "$FAILS" = "0" ]
