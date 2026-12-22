#!/usr/bin/env bash
# What happens on a box that already has the user's own agent settings: dry run first, then the real
# install with backups, then uninstall. The user's own keys and servers must survive all of it.
# Works in Docker (docker.sh existing) and on this machine (sandbox.sh bash docker/existing.sh).
set -uo pipefail

SRC="${SRC:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"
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
CL="$HOME/.claude.json"
CX="$HOME/.codex/config.toml"
export PATH="$HOME/.local/bin:$HOME/.npm-global/bin:$PATH"

step "0. the user's own settings (made up for this test)"
mkdir -p "$HOME/.config/opencode" "$HOME/.codex"
cat >"$OC" <<'JSON'
{"$schema":"https://opencode.ai/config.json","theme":"my-theme","mcp":{"mine":{"type":"local","command":["echo","mine"]},"serena":{"type":"local","command":["echo","my-own-serena"]}}}
JSON
cat >"$CL" <<'JSON'
{"userSetting":42,"mcpServers":{"mine":{"type":"stdio","command":"echo","args":["mine"]},"serena":{"type":"stdio","command":"echo","args":["my-own-serena"]}}}
JSON
cat >"$CX" <<'TOML'
model = "my-model"

[mcp_servers.mine]
command = "echo"
args = ["mine"]
TOML
snap() { sha256sum "$OC" "$CL" "$CX" | sha256sum; }
before="$(snap)"

step "1. --dry-run changes nothing"
dk install basic-memory serena --opencode --claude --codex --global --dry-run --yes
check "no user file changed" test "$before" = "$(snap)"
check "no devkit home created" test ! -e "$HOME/.devkit/state.json"

step "2. the real install"
dk install basic-memory serena --opencode --claude --codex --global --yes
echo "exit=$?"
check "opencode: own server kept" jq -e '.mcp.mine.command == ["echo","mine"]' "$OC"
check "opencode: own theme kept" jq -e '.theme == "my-theme"' "$OC"
check "opencode: basic-memory added" jq -e '.mcp["basic-memory"].command[1] == "mcp"' "$OC"
check "opencode: unmanaged serena left alone" jq -e '.mcp.serena.command == ["echo","my-own-serena"]' "$OC"
check "claude: own server and setting kept" jq -e '.userSetting == 42 and .mcpServers.mine.command == "echo"' "$CL"
check "claude: basic-memory added" jq -e '.mcpServers["basic-memory"]' "$CL"
check "claude: unmanaged serena left alone" jq -e '.mcpServers.serena.command == "echo"' "$CL"
check "codex: own model and server kept" bash -c "grep -q 'model = \"my-model\"' '$CX' && grep -q '\[mcp_servers.mine\]' '$CX'"
check "codex: basic-memory block added" grep -q '>>> devkit:basic-memory' "$CX"
check "backups were taken" test -n "$(find "$HOME/.devkit/backups" -type f 2>/dev/null | head -1)"
echo "--- backups:"
find "$HOME/.devkit/backups" -type f 2>/dev/null | sed "s#$HOME/##" | head
check "a backup holds the original opencode.json" bash -c "for f in \$(find '$HOME/.devkit/backups' -type f -name '*opencode.json*'); do jq -e '.mcp.serena.command == [\"echo\",\"my-own-serena\"] and (.mcp | has(\"basic-memory\") | not)' \"\$f\" >/dev/null 2>&1 && exit 0; done; exit 1"

step "3. a second install changes nothing"
after1="$(snap)"
dk install basic-memory serena --opencode --claude --codex --global --yes >/dev/null 2>&1
check "files identical after a second run" test "$after1" = "$(snap)"

step "4. uninstall removes only what devkit wrote"
dk uninstall basic-memory serena --keep-tool --yes
check "opencode: basic-memory removed" jq -e '.mcp | has("basic-memory") | not' "$OC"
check "opencode: own server, theme and serena kept" jq -e '.mcp.mine and .theme == "my-theme" and .mcp.serena.command == ["echo","my-own-serena"]' "$OC"
check "claude: own server, setting and serena kept" jq -e '.userSetting == 42 and .mcpServers.mine and .mcpServers.serena.command == "echo" and (.mcpServers | has("basic-memory") | not)' "$CL"
check "codex: own settings kept, block gone" bash -c "grep -q 'model = \"my-model\"' '$CX' && grep -q '\[mcp_servers.mine\]' '$CX' && ! grep -q '>>> devkit:' '$CX'"

printf '\n%s failed checks\n' "$FAILS"
[ "$FAILS" = "0" ]
