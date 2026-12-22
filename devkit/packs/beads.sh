#!/usr/bin/env bash
# Beads (bd): task tracking inside the repository. The database lives in the project's .beads/, which is git-ignored.
pack_describe() { echo "Task tracking that lives in the repository (Beads)"; }
pack_default_scope() { echo project; }
pack_tools() { printf '%s\n' bd beads-mcp; }
pack_install_tool() {
  if [ -z "$(locate bd)" ]; then
    if have brew; then
      run brew install beads
    elif have npm; then
      run npm install -g @beads/bd
    else die "install beads with Homebrew (brew install beads) or npm (npm install -g @beads/bd)"; fi
  fi
  have uv || die "uv is required to install beads-mcp: https://docs.astral.sh/uv/"
  [ -n "$(locate beads-mcp)" ] || run uv tool install beads-mcp
}
pack_uninstall_tool() {
  if have brew && brew list --formula beads >/dev/null 2>&1; then
    run brew uninstall beads
  else run npm uninstall -g @beads/bd; fi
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
  # bd init must run inside the project: -C only accepts a project that already has a .beads folder.
  if is_dry; then
    plan "cd $project && bd init --prefix ${prefix:-bd}"
    return 0
  fi
  (cd "$project" && "$(tool_path bd)" init --non-interactive --init-if-missing --skip-hooks --skip-agents --prefix "${prefix:-bd}")
}
