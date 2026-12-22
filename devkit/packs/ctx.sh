#!/usr/bin/env bash
# Context Mode: keeps large command output out of the conversation.
# It ships its own agent setup (hooks, marketplace, rollback), so devkit delegates to it.
pack_describe() { echo "Keeps large command output out of the conversation (Context Mode)"; }
pack_tools() { echo context-mode; }
pack_install_tool() {
  have npm || die "npm is required to install context-mode"
  run npm install -g "context-mode$(pin_suffix context-mode @)"
}
pack_uninstall_tool() { run npm uninstall -g context-mode; }
pack_data_name() { :; } # CONTEXT_MODE_DATA_DIR cannot be set through its own setup; it keeps ~/.context-mode
pack_ctx_id() {
  case "$1" in claude) echo claude-code ;; *) echo "$1" ;; esac
}
pack_configure_agent() {
  local bin
  bin="$(tool_path context-mode)"
  [ -n "$bin" ] || {
    is_dry && {
      plan "context-mode setup --agents $(pack_ctx_id "$1") --yes"
      return 0
    }
    die "context-mode is not installed"
  }
  run "$bin" setup --agents "$(pack_ctx_id "$1")" --yes --no-input --quiet
}
pack_unconfigure_agent() {
  local bin
  bin="$(tool_path context-mode)"
  [ -n "$bin" ] || return 0
  run "$bin" setup --remove --agents "$(pack_ctx_id "$1")" --yes --no-input --quiet
}
pack_project_paths() { echo ".context-mode/"; }
