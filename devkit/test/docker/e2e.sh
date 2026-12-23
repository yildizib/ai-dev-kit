#!/usr/bin/env bash
# shellcheck disable=SC2016 # single quotes are intended: the command runs in a child shell or is a jq filter
# Real installs on a clean Linux box (run it through docker.sh). It downloads and installs the actual tools,
# configures OpenCode, Claude Code and Codex, and checks every command: list, install, doctor, uninstall.
set -uo pipefail

SRC="${SRC:-/src}"
DK="${DEVKIT:-$SRC/devkit/devkit}"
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
  if "$@" >/dev/null 2>&1; then ok "$what"; else bad "$what"; fi
}
dk() { "$DK" "$@"; }

OC="$HOME/.config/opencode/opencode.json"
export PATH="$HOME/.local/bin:$HOME/.npm-global/bin:$PATH"

step "0. a clean box: nothing installed yet"
dk list
check "no devkit home yet" test ! -e "$HOME/.devkit"
check "no bd" test -z "$(command -v bd || true)"

step "1. install every pack for every agent (real downloads)"
npm install -g @openai/codex >/dev/null 2>&1 || echo "  note  the codex CLI could not be installed here"
dk install all --opencode --claude --codex --global --yes 2>&1 | tee "$HOME/install.log"
echo "exit=${PIPESTATUS[0]}"
check "devkit printed no warnings (a failed setup used to pass unnoticed)" bash -c "! grep -q '^WARN' '$HOME/install.log'"
echo "--- tools on this box:"
for t in basic-memory serena bd beads-mcp context-mode rtk; do printf '  %-14s %s\n' "$t" "$(command -v "$t" || echo MISSING)"; done
check "basic-memory installed" command -v basic-memory
check "serena installed" command -v serena
check "bd installed" command -v bd
check "bd really runs (an installed binary can still fail to start)" bd version
check "rtk really runs" rtk --version
check "beads-mcp installed" command -v beads-mcp
check "context-mode installed" command -v context-mode
check "rtk installed" command -v rtk

step "2. what devkit wrote"
check "opencode: basic-memory entry with data env" jq -e --arg d "$HOME/.devkit/basic-memory" '.mcp["basic-memory"].environment.BASIC_MEMORY_CONFIG_DIR == $d' "$OC"
check "opencode: serena entry with SERENA_HOME" jq -e --arg d "$HOME/.devkit/serena" '.mcp.serena.environment.SERENA_HOME == $d' "$OC"
check "opencode: beads entry" jq -e '.mcp.beads.command[0] | endswith("beads-mcp")' "$OC"
check "claude: three servers" jq -e '.mcpServers | keys | length == 3' "$HOME/.claude.json"
check "codex: three server blocks and the status line block" test "$(grep -c '^# >>> devkit:' "$HOME/.codex/config.toml")" = "4"
check "config.json records tools" jq -e '.tools | has("bd") and has("rtk") and has("basic-memory")' "$HOME/.devkit/config.json"
check "data folders exist" test -d "$HOME/.devkit/basic-memory" -a -d "$HOME/.devkit/serena"
echo "--- opencode.json:"
jq -c '.mcp | keys' "$OC"

step "3. OpenCode v2 reads the entries"
oc_version="$(opencode --version 2>&1 | head -1)"
echo "$oc_version"
check "this is OpenCode v2" bash -c "echo '$oc_version' | grep -q '^opencode v2\\.'"
# v2 normalizes the config into mcp.servers; "opencode mcp list" does not show config-file servers here.
oc_servers() { opencode debug config 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g' | jq -r '[.[].info.mcp.servers // {} | keys[]] | unique | .[]'; }
oc_servers | tee "$HOME/oc-global.txt"
for s in basic-memory serena beads; do check "opencode: $s is in the effective config" grep -qx "$s" "$HOME/oc-global.txt"; done

step "3b. Claude Code reads the entries"
echo "claude $(claude --version 2>&1 | head -1)"
claude mcp list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | head -12 | tee "$HOME/claude-mcp.txt"
for s in basic-memory serena beads; do check "claude: $s listed" grep -q "$s" "$HOME/claude-mcp.txt"; done

step "3c. Codex reads the entries"
if command -v codex >/dev/null 2>&1; then
  codex mcp list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | head -12 | tee "$HOME/codex-mcp.txt"
  for s in basic-memory serena beads; do check "codex: $s listed" grep -q "$s" "$HOME/codex-mcp.txt"; done
else
  echo "  skip  the codex CLI could not be installed here"
fi

step "3d. the status line"
check "claude: statusLine points at the devkit copy" jq -e '.statusLine.command | endswith("/.devkit/plugins/claude/statusline/claude-statusline.ts")' "$HOME/.claude/settings.json"
check "codex: status_line is in the config" grep -q '^status_line = \["model-with-reasoning"' "$HOME/.codex/config.toml"
# the command Claude Code would run, fed the JSON it sends (the quota file goes to a throw-away HOME)
SL_CMD="$(jq -r '.statusLine.command' "$HOME/.claude/settings.json")"
SL_NOW="$(date +%s)"
SL_OUT="$(printf '{"model":{"display_name":"Opus"},"context_window":{"used_percentage":8},"rate_limits":{"five_hour":{"used_percentage":23.5,"resets_at":%s},"seven_day":{"used_percentage":41.2,"resets_at":%s}},"workspace":{"current_dir":"/"}}' "$((SL_NOW + 3600))" "$((SL_NOW + 86400))" | HOME="$HOME/sl-home" sh -c "$SL_CMD")"
echo "  status line: $SL_OUT"
check "the status line command prints model, context and quota" bash -c "echo '$SL_OUT' | grep -q '^\[Opus\] ctx 8% | 5h 24% | 7d 41%'"
check "and keeps the quota for the OpenCode sidebar" test -f "$HOME/sl-home/.cache/opencode-usage-sidebar/claude.json"

step "3e. the task tracker for Codex, OpenCode and Claude"
if command -v codex >/dev/null 2>&1; then
  check "codex lists the task-tracker plugin as installed" bash -c "codex plugin list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E '^task-tracker@devkit +installed'"
  check "codex lists its MCP server" bash -c "codex mcp list 2>&1 | grep -q task-tracker"
fi
TT="$HOME/.devkit/plugins/codex/task-tracker"
mkdir -p "$HOME/tt-proj" && git -C "$HOME/tt-proj" init -q
TT_OUT="$(cd "$HOME/tt-proj" && printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"task_create","arguments":{"title":"Epic","subtasks":[{"title":"one"}]}}}' | node "$TT/server.ts")"
check "the Codex server (real Node) creates tasks" bash -c "echo '$TT_OUT' | grep -q 'created 2'"
check "the tasks are in .devkit/tasks.json and the folder ignores itself" bash -c "jq -e '.tasks | length == 2' '$HOME/tt-proj/.devkit/tasks.json' && test \"\$(cat '$HOME/tt-proj/.devkit/.gitignore')\" = '*'"
check "OpenCode has the tools and the sidebar" bash -c "jq -e '[.plugins[] | select(endswith(\"/task-tracker\"))] | length == 1' '$HOME/.config/opencode/opencode.json' && jq -e '[.plugins[] | select(endswith(\"/tasks-sidebar\"))] | length == 1' '$HOME/.config/opencode/cli.json'"

step "4. a project with git: devkit keeps AI state out of git"
mkdir -p "$HOME/proj" && cd "$HOME/proj" && git init -q && git config user.email t@t && git config user.name t
echo "# demo" >README.md && git add README.md && git commit -qm init
dk install beads serena rtk --project "$HOME/proj" --opencode --yes
check "opencode.json in the project" jq -e '.mcp.beads' "$HOME/proj/opencode.json"
check ".beads exists (bd init ran)" test -d "$HOME/proj/.beads"
check ".beads is git-ignored" git -C "$HOME/proj" check-ignore -q .beads/x
check ".serena is git-ignored" git -C "$HOME/proj" check-ignore -q .serena/x
check ".rtk is git-ignored" git -C "$HOME/proj" check-ignore -q .rtk/x
check "git status shows only devkit's own files" test -z "$(git -C "$HOME/proj" status --porcelain | grep -vE 'opencode.json|\.gitignore' || true)"
git -C "$HOME/proj" status --short

step "4b. opencode opened inside the project"
if command -v opencode >/dev/null 2>&1; then
  (cd "$HOME/proj" && oc_servers) | tee "$HOME/oc-project.txt"
  check "project run has beads in the effective config" grep -qx 'beads' "$HOME/oc-project.txt"
  check "project run has serena in the effective config" grep -qx 'serena' "$HOME/oc-project.txt"
  check "project run has basic-memory in the effective config" grep -qx 'basic-memory' "$HOME/oc-project.txt"
fi
echo "--- opencode plugins after the ctx setup:"
jq -c '.plugin // .plugins // "none"' "$OC"

step "4c. the OpenCode and Claude Code terminal UIs start in the project (tmux)"
tui_smoke() {
  local name="$1" cmd="$2" out="$HOME/tui-$1.txt"
  tmux kill-session -t "$name" 2>/dev/null
  tmux new-session -d -s "$name" -x 140 -y 40 -c "$HOME/proj" "$cmd"
  sleep 12
  tmux capture-pane -p -t "$name" >"$out" 2>/dev/null
  if tmux has-session -t "$name" 2>/dev/null; then ok "$name TUI is still running after 12s"; else bad "$name TUI exited early"; fi
  check "$name TUI drew something" test "$(wc -c <"$out")" -gt 200
  head -40 "$out" | sed 's/^/    | /'
  tmux kill-session -t "$name" 2>/dev/null
}
if command -v tmux >/dev/null 2>&1; then
  tui_smoke opencode "opencode"
  tui_smoke claude "claude"
else
  echo "  skip  tmux is not installed in this box"
fi

step "5. doctor"
dk doctor --deep
code=$?
echo "doctor exit=$code"
check "doctor exits 0 on a healthy box" test "$code" = "0"
dk doctor basic-memory --opencode --claude --codex --json | jq -c 'map(.level) | group_by(.) | map({(.[0]): length}) | add'
dk doctor beads --project "$HOME/proj" --opencode

step "6. a second install changes nothing"
snap() { (
  cd "$HOME" && jq -S .mcpServers .claude.json | sha256sum | sed "s/-$/claude.json:mcpServers/" && sha256sum "$OC" .config/opencode/cli.json .devkit/config.json .devkit/state.json proj/.gitignore
  sed -n '/>>> devkit:/,/<<< devkit:/p' .codex/config.toml | sha256sum | sed "s/-$/codex:devkit-blocks/"
); }
snap >"$HOME/before.sha"
before="$(sha256sum <"$HOME/before.sha")"
dk install all --opencode --claude --codex --global --yes >/dev/null 2>&1
dk install beads serena rtk --project "$HOME/proj" --opencode --yes >/dev/null 2>&1
snap >"$HOME/after.sha"
after="$(sha256sum <"$HOME/after.sha")"
diff "$HOME/before.sha" "$HOME/after.sha" | sed "s/^/        changed: /" | head
check "config files are identical after a second run" test "$before" = "$after"

step "6b. the plugins devkit installed, as OpenCode v2 and the Claude CLI see them"
check "plugin copies exist" test -f "$HOME/.devkit/plugins/opencode/usage-sidebar/package.json" -a -f "$HOME/.devkit/plugins/claude/mask/.claude-plugin/plugin.json"
check "ssh-manager has its dependencies" test -d "$HOME/.devkit/plugins/opencode/ssh-manager/node_modules/ssh2"
check "opencode.json lists the server plugins" jq -e '[.plugins[] | select(contains(".devkit/plugins"))] | length == 3' "$OC"
check "cli.json lists the terminal UI plugins" jq -e '(.plugins | length) == 6' "$HOME/.config/opencode/cli.json"
check "OpenCode v2 reads the plugin entries" bash -c "opencode debug config 2>/dev/null | sed 's/\\x1b\\[[0-9;]*m//g' | grep -q '.devkit/plugins/opencode/usage-sidebar'"
claude plugin list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | tee "$HOME/plugin-list.txt"
for p in mask task-tracker token-saver; do check "$p is in claude plugin list" grep -q "$p" "$HOME/plugin-list.txt"; done
check "the Claude plugins were installed from the devkit copies" grep -q ".devkit/plugins/claude" "$HOME/plugin-list.txt"
dk doctor plugins --opencode --claude
check "doctor is clean for plugins" dk doctor plugins --opencode --claude
rm -f "$HOME/.config/opencode/cli.json"
check "doctor --fix restores a deleted cli.json" bash -c "'$DK' doctor plugins --opencode --fix >/dev/null 2>&1; jq -e '.plugins | length == 6' '$HOME/.config/opencode/cli.json'"

step "6c. disable and enable plugins, as OpenCode v2 and the Claude CLI see them"
dk disable plugins usage-sidebar token-saver
check "disabled OpenCode plugin is out of the config" jq -e '[.plugins[] | select(contains("usage-sidebar"))] | length == 0' "$OC"
check "OpenCode v2 no longer loads it" bash -c "! opencode debug config 2>/dev/null | sed 's/\\x1b\\[[0-9;]*m//g' | grep -q '.devkit/plugins/opencode/usage-sidebar'"
check "its copy is kept" test -d "$HOME/.devkit/plugins/opencode/usage-sidebar"
claude plugin list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' >"$HOME/plugin-list.txt"
check "the Claude CLI shows token-saver as disabled" bash -c "grep -A4 token-saver '$HOME/plugin-list.txt' | grep -qi disabled"
check "doctor is clean with disabled plugins" dk doctor plugins --opencode --claude
dk install plugins --opencode --claude
check "a plain install keeps them disabled" jq -e '[.plugins[] | select(contains("usage-sidebar"))] | length == 0' "$OC"
claude plugin list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' >"$HOME/plugin-list.txt"
check "and the Claude CLI still shows token-saver as disabled" bash -c "grep -A4 token-saver '$HOME/plugin-list.txt' | grep -qi disabled"
check "a plain install over a disabled plugin gives no warning" bash -c "! '$DK' install plugins --claude 2>&1 | grep -q 'could not disable'"
dk enable plugins usage-sidebar token-saver
check "OpenCode plugin is back" jq -e '[.plugins[] | select(contains("usage-sidebar"))] | length == 1' "$OC"
claude plugin list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' >"$HOME/plugin-list.txt"
check "the Claude CLI shows token-saver as enabled" bash -c "grep -A4 token-saver '$HOME/plugin-list.txt' | grep -qi enabled"
check "doctor is clean after enable" dk doctor plugins --opencode --claude

step "6d. a stale Claude marketplace: doctor finds it, --migrate replaces it"
cp -R "$HOME/.devkit/plugins/claude/mask" "$HOME/old-mask"
dk uninstall plugins mask --claude --yes
claude plugin marketplace add "$HOME/old-mask" >/dev/null 2>&1
claude plugin install mask@mask-marketplace >/dev/null 2>&1
rm -rf "$HOME/old-mask"
dk doctor --claude 2>&1 | tee "$HOME/doctor-paths.txt"
check "doctor names the marketplace that points at the deleted folder" grep -q "marketplace mask-marketplace is at $HOME/old-mask, which does not exist" "$HOME/doctor-paths.txt"
check "and suggests --migrate" grep -q 'devkit install plugins mask --claude --migrate' "$HOME/doctor-paths.txt"
dk install plugins mask --claude --yes 2>&1 | tee "$HOME/install-stale.txt"
check "a plain install warns instead of silently using the old marketplace" grep -q 'not the devkit copy' "$HOME/install-stale.txt"
dk install plugins mask --claude --migrate --yes
claude plugin marketplace list 2>&1 | sed 's/\x1b\[[0-9;]*m//g' >"$HOME/marketplaces.txt"
check "the marketplace now comes from the devkit copy" grep -q ".devkit/plugins/claude/mask" "$HOME/marketplaces.txt"
check "doctor finds no missing paths any more" bash -c "'$DK' doctor --claude 2>&1 | grep -q 'paths  all [0-9]* paths'"
check "the plugin is installed again" bash -c "claude plugin list 2>&1 | grep -q 'mask@mask-marketplace'"

step "7. uninstall"
dk uninstall beads serena rtk --project "$HOME/proj" --opencode --keep-tool --yes
check "project entry removed" jq -e '(.mcp // {}) | has("beads") | not' "$HOME/proj/opencode.json"
check "managed .gitignore block removed" test -z "$(grep 'devkit (managed)' "$HOME/proj/.gitignore" || true)"
dk uninstall all --keep-tool --yes
check "opencode entries removed" jq -e '(.mcp // {}) | length == 0' "$OC"
check "claude entries removed" jq -e '(.mcpServers // {}) | length == 0' "$HOME/.claude.json"
check "codex blocks removed" test -z "$(grep '>>> devkit:' "$HOME/.codex/config.toml" || true)"
check "state is empty" jq -e '.managed | length == 0' "$HOME/.devkit/state.json"
check "plugin copies are removed" test ! -d "$HOME/.devkit/plugins/opencode" -a ! -d "$HOME/.devkit/plugins/claude"
check "claude plugins are uninstalled" bash -c "! claude plugin list 2>/dev/null | grep -q mask"
check "data folders are kept" test -d "$HOME/.devkit/basic-memory"
check "tools are still installed (--keep-tool)" command -v basic-memory

printf '\n%s failed checks\n' "$FAILS"
[ "$FAILS" = "0" ]
