#!/usr/bin/env bash
# Pack loading. Each packs/<name>.sh overrides the defaults below.
#   pack_describe        one line
#   pack_default_scope   global | project
#   pack_tools           binary names; the first is the main tool
#   pack_install_tool / pack_uninstall_tool
#   pack_data_name       folder under the devkit home, empty when the tool cannot be relocated
#   pack_legacy_dir      where the tool keeps its data without devkit
#   pack_env <datadir>   KEY=VALUE lines for the MCP entry
#   pack_has_mcp, pack_mcp_args <agent>   an MCP entry written by devkit
#   pack_configure_agent / pack_unconfigure_agent <agent> <scope> <project>   custom setup (return 2: not handled)
#   (unconfigure may return 3: nothing to remove for this agent)
#   pack_partial <agent>   true when an uninstall removed only part of the agent setup, so the state entry stays
#   pack_project_paths   paths to keep out of git, one per line
#   pack_project_init <project>
#   pack_doctor_extra    deep checks
#   pack_check_tool      doctor rows about what the tool needs from the machine (no agent involved)
#   pack_check_agent <agent> <scope>   doctor rows for a pack whose agent setup is not an MCP entry
#   pack_hint            a line shown after install

PACKS="basic-memory serena ctx rtk beads plugins"
PACK=""
DEVKIT_ROOT="${DEVKIT_ROOT:-}"

pack_valid() {
  case " $PACKS " in *" $1 "*) return 0 ;; *) return 1 ;; esac
}

# shellcheck disable=SC2317,SC2329 # the packs call these defaults indirectly
pack_defaults() {
  pack_describe() { :; }
  pack_default_scope() { echo global; }
  pack_tools() { :; }
  pack_install_tool() { :; }
  pack_uninstall_tool() { :; }
  pack_data_name() { :; }
  pack_legacy_dir() { :; }
  pack_env() { :; }
  pack_has_mcp() { return 1; }
  pack_mcp_args() { :; }
  pack_configure_agent() { return 2; }
  pack_unconfigure_agent() { return 2; }
  pack_partial() { return 1; }
  pack_project_paths() { :; }
  pack_project_init() { :; }
  pack_doctor_extra() { :; }
  pack_check_tool() { :; }
  pack_hint() { :; }
}

pack_load() {
  pack_valid "$1" || die "unknown pack: $1 (packs: $PACKS)"
  # shellcheck disable=SC2034 # read by the commands and the pack files
  PACK="$1"
  pack_defaults
  # shellcheck source=/dev/null
  . "$DEVKIT_ROOT/packs/$1.sh"
}

pack_main_tool() { pack_tools | head -n 1; }

# data_dir_for pack: where devkit keeps the pack's data, or empty.
pack_data_dir() {
  local name
  name="$(pack_data_name)"
  [ -n "$name" ] && printf '%s/%s' "$(devkit_home)" "$name"
}

# locate name: a command on PATH, or in the usual user-level install folders that PATH may not include yet.
locate() {
  local found dir
  found="$(command -v "$1" 2>/dev/null || true)"
  if [ -n "$found" ]; then
    printf '%s' "$found"
    return 0
  fi
  # DEVKIT_ISOLATED=1 (used by test/sandbox.sh) limits the search to PATH and the home folder.
  local dirs=("$HOME/.local/bin" "$HOME/.cargo/bin")
  [ "${DEVKIT_ISOLATED:-0}" = "1" ] || dirs+=(/opt/homebrew/bin /usr/local/bin)
  for dir in "${dirs[@]}"; do
    if [ -x "$dir/$1" ]; then
      printf '%s' "$dir/$1"
      return 0
    fi
  done
  return 0
}

# tool_path name: recorded path, then PATH and the usual folders.
tool_path() {
  local recorded
  recorded="$(cfg_get ".tools[\"$1\"]")"
  if [ -n "$recorded" ] && [ -x "$recorded" ]; then
    printf '%s' "$recorded"
    return 0
  fi
  locate "$1"
}

# env_json: the KEY=VALUE lines from stdin as a JSON object.
env_json() {
  jq -Rn '[inputs | select(length>0) | split("=") | {(.[0]): (.[1:] | join("="))}] | add // {}'
}
