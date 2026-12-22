#!/usr/bin/env bash
# Serena: symbol-level code navigation. Global config in ~/.devkit/serena, per-project state in .serena/.
pack_describe() { echo "Symbol-level code navigation and editing (Serena)"; }
pack_default_scope() { echo project; }
pack_tools() { echo serena; }
pack_install_tool() {
  have uv || die "uv is required to install serena: https://docs.astral.sh/uv/"
  local spec
  spec="serena-agent$(pin_suffix serena ==)"
  [ "$spec" != "serena-agent" ] || spec="serena-agent@latest"
  run uv tool install -p "$TOOL_PYTHON" "$spec" --prerelease=allow
}
pack_uninstall_tool() { run uv tool uninstall serena-agent; }
pack_data_name() { echo serena; }
pack_legacy_dir() { echo "$HOME/.serena"; }
pack_env() { printf 'SERENA_HOME=%s\n' "$1"; }
pack_has_mcp() { return 0; }
pack_mcp_args() {
  local context
  case "$1" in claude) context=claude-code ;; codex) context=codex ;; *) context=ide ;; esac
  printf '%s\n' start-mcp-server --context "$context" --project-from-cwd \
    --enable-web-dashboard false --enable-gui-log-window false
}
pack_project_paths() { echo ".serena/"; }
