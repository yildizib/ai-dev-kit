#!/usr/bin/env bash
# Basic Memory: notes that persist across chats. MCP server, config and database in ~/.devkit/basic-memory.
pack_describe() { echo "Notes that persist across chats (Basic Memory)"; }
pack_tools() { echo basic-memory; }
pack_install_tool() {
  have uv || die "uv is required to install basic-memory: https://docs.astral.sh/uv/"
  run uv tool install "basic-memory$(pin_suffix basic-memory ==)" -p "$TOOL_PYTHON"
}
pack_uninstall_tool() { run uv tool uninstall basic-memory; }
pack_data_name() { echo basic-memory; }
pack_legacy_dir() { echo "$HOME/.basic-memory"; }
pack_env() {
  printf 'BASIC_MEMORY_CONFIG_DIR=%s\n' "$1"
  printf 'BASIC_MEMORY_FORCE_LOCAL=true\n'
}
pack_has_mcp() { return 0; }
pack_mcp_args() { echo mcp; }
