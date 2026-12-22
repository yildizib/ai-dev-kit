#!/usr/bin/env bash
# Context Mode: keeps large command output out of the conversation.
# It ships its own agent setup (hooks, marketplace, rollback), so devkit delegates to it.
pack_describe() { echo "Keeps large command output out of the conversation (Context Mode)"; }
pack_tools() { echo context-mode; }

# The Node that the pinned context-mode (versions.json) asks for. Raise it when the pin moves to a release that needs more.
CTX_MIN_NODE=24.15.0
ctx_node_version() {
  have node || return 0
  node -p 'process.versions.node' 2>/dev/null || true
}
# ctx_node_ok: Node is new enough. With no node to ask, npm and the tool report it themselves.
ctx_node_ok() {
  local v
  v="$(ctx_node_version)"
  [ -z "$v" ] || version_ge "$v" "$CTX_MIN_NODE"
}
ctx_node_message() {
  printf 'context-mode needs Node %s or newer; this machine has %s. Install a newer Node (nvm install 24, or nodejs.org), put it first on PATH, then run: devkit install ctx' \
    "$CTX_MIN_NODE" "$(ctx_node_version)"
}

pack_install_tool() {
  have npm || die "npm is required to install context-mode"
  # The package still installs, so a later Node upgrade is all that is missing.
  ctx_node_ok || warn "$PACK  $(ctx_node_message)"
  run npm install -g "context-mode$(pin_suffix context-mode @)"
}
pack_uninstall_tool() { run npm uninstall -g context-mode; }
pack_data_name() { :; } # CONTEXT_MODE_DATA_DIR cannot be set through its own setup; it keeps ~/.context-mode
pack_ctx_id() {
  case "$1" in claude) echo claude-code ;; *) echo "$1" ;; esac
}
pack_configure_agent() {
  local bin
  if ! ctx_node_ok; then
    warn "$PACK  $1: setup skipped. $(ctx_node_message)"
    return 3
  fi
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
pack_check_tool() {
  if ! have node; then
    report WARN "$PACK" "node not found; context-mode needs Node $CTX_MIN_NODE or newer" "install Node $CTX_MIN_NODE or newer (nvm install 24), then: devkit install ctx"
  elif ctx_node_ok; then
    report OK "$PACK" "node $(ctx_node_version) (context-mode needs $CTX_MIN_NODE or newer)"
  else
    report WARN "$PACK" "node $(ctx_node_version) is too old: context-mode needs $CTX_MIN_NODE or newer" "install Node $CTX_MIN_NODE or newer (nvm install 24), then: devkit install ctx"
  fi
}
