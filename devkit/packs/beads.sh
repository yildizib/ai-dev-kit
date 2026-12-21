#!/usr/bin/env bash
# Beads (bd): task tracking inside the repository. The database lives in the project's .beads/, which is git-ignored.
pack_describe() { echo "Task tracking that lives in the repository (Beads)"; }
pack_default_scope() { echo project; }
pack_tools() { printf '%s\n' bd beads-mcp; }
pack_install_tool() {
  have brew || die "Homebrew is required to install beads: https://brew.sh"
  have uv || die "uv is required to install beads-mcp: https://docs.astral.sh/uv/"
  have bd || run brew install beads
  have beads-mcp || run uv tool install beads-mcp
}
pack_uninstall_tool() {
  run brew uninstall beads
  run uv tool uninstall beads-mcp
}
pack_env() { printf 'BEADS_PATH=%s\n' "$(tool_path bd)"; }
pack_has_mcp() { return 0; }
pack_mcp_command() { echo beads-mcp; }
pack_mcp_args() { :; }
pack_project_paths() { printf '%s\n' ".beads/" ".beads.gate.lock" ".dolt/"; }
pack_project_init() {
  local project="$1" prefix
  [ -d "$project/.beads" ] && return 0
  prefix="$(basename "$project" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]\{1,\}/-/g; s/^-//; s/-$//')"
  run "$(tool_path bd)" -C "$project" init --non-interactive --init-if-missing --skip-hooks --skip-agents --prefix "${prefix:-bd}"
}
