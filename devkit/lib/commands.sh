#!/usr/bin/env bash
# The commands: install, uninstall, enable, disable, doctor, list.
# Flags arrive as globals set by the entry script:
#   AGENTS (space list), GLOBAL (0/1), PROJECT (absolute path or empty), DRY_RUN, YES,
#   DEEP, FORCE, KEEP_TOOL, MIGRATE, PLUGIN_NAMES and PLUGIN_SKIP (space lists, see packs/plugins.sh).

# scopes_for_pack: "global", "project", both, or "none" when a project pack has no scope given.
scopes_for_pack() {
  local out=""
  [ "$GLOBAL" = "1" ] && out="global"
  [ -n "$PROJECT" ] && out="${out:+$out }project"
  if [ -z "$out" ]; then
    if [ "$(pack_default_scope)" = "global" ]; then out="global"; else out="none"; fi
  fi
  printf '%s' "$out"
}

mcp_name() {
  if [ "$(type -t pack_mcp_name)" = "function" ]; then pack_mcp_name; else printf '%s' "$PACK"; fi
}
mcp_command() {
  if [ "$(type -t pack_mcp_command)" = "function" ]; then pack_mcp_command; else pack_main_tool; fi
}

# build_spec agent datadir: the MCP spec JSON for the loaded pack.
build_spec() {
  local agent="$1" data="$2" cmd path args env
  cmd="$(mcp_command)"
  path="$(tool_path "$cmd")"
  [ -n "$path" ] || path="$cmd"
  args="$(pack_mcp_args "$agent" | jq -R -s 'split("\n") | map(select(length > 0))')"
  env="$(pack_env "$data" | env_json)"
  jq -cn --arg c "$path" --argjson a "$args" --argjson e "$env" '{command:$c, args:$a, env:$e}'
}

# probe cmd args...: runs a tool with the pack's data folder in its environment, so a harmless
# "--version" never creates files in the tool's default folder (which would look like old data).
probe() {
  local data line vars
  data="$(cfg_get ".data[\"$PACK\"]")"
  # Not set up yet: probe with a throwaway folder so a read-only command never creates the real one.
  local scratch=""
  if [ -z "$data" ]; then
    scratch="$(mktemp -d)"
    data="$scratch"
  fi
  vars="$(pack_env "$data")"
  local rc=0
  (
    while IFS= read -r line; do [ -n "$line" ] && export "${line?}"; done <<<"$vars"
    "$@" </dev/null
  ) || rc=$?
  [ -z "$scratch" ] || rm -rf "$scratch"
  return "$rc"
}
# pack_version path: first line of "<tool> --version", or empty.
pack_version() { probe "$1" --version 2>/dev/null | head -n 1 || true; }

# ---- install ---------------------------------------------------------------
# should_install tool: the tool is missing, or --update was given and its version is not the tested one.
should_install() {
  local path want got
  path="$(locate "$1")"
  [ -n "$path" ] || return 0
  [ "$UPDATE" = "1" ] || return 1
  want="$(pinned_version "$1")"
  got="$(semver_of "$(pack_version "$path")")"
  [ -n "$want" ] && [ -n "$got" ] && [ "$want" != "$got" ]
}

install_tool() {
  local tool bin path
  bin="$(pack_main_tool)"
  [ -n "$bin" ] || return 0 # a pack without a tool (plugins)
  local installed_now=0
  if should_install "$bin"; then
    info "$PACK  installing $bin $(pinned_version "$bin")"
    pack_install_tool
    installed_now=1
  else
    ok "$PACK  $bin already installed ($(pack_version "$(locate "$bin")"))"
  fi
  local tools
  tools="$(pack_tools)"
  while IFS= read -r tool; do
    [ -n "$tool" ] || continue
    path="$(locate "$tool")"
    if [ -n "$path" ]; then
      cfg_set_tool "$tool" "$path"
      # A package manager can report success and still leave a tool that cannot start (a blocked install script, a missing wheel).
      if [ "$installed_now" = "1" ] && ! is_dry && ! probe "$path" --version >/dev/null 2>&1 && ! probe "$path" --help >/dev/null 2>&1; then
        warn "$PACK  $tool was installed but does not start ($path); run it by hand to see why"
      fi
    elif ! is_dry; then
      warn "$PACK  $tool not found on PATH after install"
    fi
  done <<<"$tools"
}

# prepare_data: creates the pack's data folder, or keeps using legacy data that already exists.
prepare_data() {
  local name data legacy
  name="$(pack_data_name)"
  [ -n "$name" ] || return 0
  data="$(pack_data_dir)"
  legacy="$(pack_legacy_dir)"
  if [ -n "$legacy" ] && [ -d "$legacy" ] && [ ! -e "$data" ]; then
    if [ "$MIGRATE" = "1" ]; then
      info "$PACK  copying $legacy -> $data (the original stays in place)"
      run cp -R "$legacy" "$data"
    else
      warn "$PACK  existing data found in $legacy. devkit keeps using it. To move to $data run: devkit install $PACK --migrate"
      cfg_set_data "$PACK" "$legacy"
      return 0
    fi
  fi
  run mkdir -p "$data"
  cfg_set_data "$PACK" "$data"
}

configure_agent_scope() { # agent scope
  local agent="$1" scope="$2" project="" file name data spec rc
  [ "$scope" = "project" ] && project="$PROJECT"
  name="$(mcp_name)"
  data="$(cfg_get ".data[\"$PACK\"]")"
  rc=0
  pack_configure_agent "$agent" "$scope" "$project" || rc=$?
  if [ "$rc" = "0" ]; then
    state_add "$PACK" "$agent" "$scope" "$project" "-" "$name"
    if is_dry; then plan "$PACK  $agent: would run the tool's own setup"; else ok "$PACK  configured for $agent ($scope) by the tool's own setup"; fi
    return 0
  elif [ "$rc" = "3" ]; then
    return 0 # the pack said why it skipped this agent
  elif [ "$rc" != "2" ]; then
    warn "$PACK  setup for $agent failed"
    return 0
  fi
  pack_has_mcp || {
    info "$PACK  has no MCP server; nothing to write for $agent"
    return 0
  }
  file="$(agent_file "$agent" "$scope" "$project")"
  if ! json_valid "$file" && [ "$agent" != "codex" ]; then
    warn "$PACK  $file is not plain JSON (comments?); skipped. Add the entry by hand."
    return 0
  fi
  if agent_has_entry "$agent" "$file" "$name" && ! state_has "$PACK" "$agent" "$scope" "$project" "$name"; then
    if [ "$FORCE" != "1" ]; then
      warn "$PACK  $agent already has an entry named $name that devkit did not write; left alone (use --force to replace it)"
      return 0
    fi
  fi
  spec="$(build_spec "$agent" "$data")"
  agent_set_mcp "$agent" "$file" "$name" "$spec"
  state_add "$PACK" "$agent" "$scope" "$project" "$file" "$name"
  if is_dry; then plan "$PACK  $agent: would add $name to $file"; else ok "$PACK  $agent: $name -> $file"; fi
}

install_pack() {
  local agent scope scopes hint
  info ""
  info "== $PACK: $(pack_describe)"
  install_tool
  prepare_data
  if [ -n "$AGENTS" ]; then
    scopes="$(scopes_for_pack)"
    if [ "$scopes" = "none" ]; then
      warn "$PACK  is project-scoped: add --project <path> (or --global) to configure $AGENTS"
    else
      for agent in $AGENTS; do
        for scope in $scopes; do configure_agent_scope "$agent" "$scope"; done
      done
    fi
  fi
  if [ -n "$PROJECT" ]; then
    # Ignore the tool's folders first: `bd init` commits its own files to git unless they are already ignored.
    local paths list=() p
    paths="$(pack_project_paths)"
    while IFS= read -r p; do [ -n "$p" ] && list+=("$p"); done <<<"$paths"
    if [ "${#list[@]}" -gt 0 ]; then gitignore_apply "$PROJECT" "${list[@]}"; fi
    pack_project_init "$PROJECT"
  fi
  hint="$(pack_hint)"
  [ -n "$hint" ] && info "$PACK  next: $hint"
  return 0
}

cmd_install() {
  command -v jq >/dev/null 2>&1 || die "jq is required (brew install jq)"
  ensure_home
  [ -n "${LANG_OPT:-}" ] && cfg_set_lang "$LANG_OPT"
  local p
  for p in $SELECTED; do
    pack_load "$p"
    install_pack
  done
  is_dry && info "" && info "Dry run: nothing was changed."
  return 0
}

# ---- uninstall -------------------------------------------------------------
uninstall_pack() {
  local entries agent scope project file name
  info ""
  info "== $PACK"
  entries="$(state_entries "$PACK")"
  while IFS=$'\037' read -r agent scope project file name; do
    [ -n "$agent" ] || continue
    if [ -n "$AGENTS" ]; then case " $AGENTS " in *" $agent "*) ;; *) continue ;; esac fi
    if [ -n "$PROJECT" ] && [ "$project" != "$PROJECT" ]; then continue; fi
    if [ -z "$PROJECT" ] && [ "$GLOBAL" = "1" ] && [ "$scope" != "global" ]; then continue; fi
    if [ "$file" = "-" ]; then
      # stdin of the tool must not be the entry list this loop is reading
      local rc=0
      pack_unconfigure_agent "$agent" "$scope" "$project" </dev/null || rc=$?
      [ "$rc" != "3" ] || continue # the pack had nothing to remove for this agent
    else
      agent_unset_mcp "$agent" "$file" "$name" </dev/null
    fi
    if pack_partial "$agent"; then continue; fi # part of the setup is still there: keep the record
    state_remove "$PACK" "$agent" "$scope" "$project" "$name"
    if is_dry; then plan "$PACK  $agent: would remove $name"; else ok "$PACK  removed $name from $agent ($scope)"; fi
  done <<<"$entries"
  if [ -n "$PROJECT" ]; then gitignore_remove "$PROJECT"; fi
  local data
  data="$(cfg_get ".data[\"$PACK\"]")"
  [ -n "$data" ] && info "$PACK  data kept in $data (delete it yourself if you no longer need it)"
  if [ "$KEEP_TOOL" != "1" ] && [ -z "$AGENTS" ] && [ -z "$PROJECT" ] && [ -z "$PLUGIN_NAMES" ]; then
    if confirm "Remove the $PACK tools too?"; then
      pack_uninstall_tool
      cfg_unset_pack "$PACK"
    else
      info "$PACK  tools kept"
    fi
  fi
  return 0
}

cmd_uninstall() {
  command -v jq >/dev/null 2>&1 || die "jq is required (brew install jq)"
  ensure_home
  local p
  for p in $SELECTED; do
    pack_load "$p"
    uninstall_pack
  done
  is_dry && info "" && info "Dry run: nothing was changed."
  return 0
}

# ---- enable / disable plugins ------------------------------------------------
# cmd_toggle verb: devkit enable|disable plugins <name>... | all
cmd_toggle() {
  command -v jq >/dev/null 2>&1 || die "jq is required (brew install jq)"
  ensure_home
  pack_load plugins
  plugins_toggle "$1"
  is_dry && info "" && info "Dry run: nothing was changed."
  return 0
}

# ---- doctor ------------------------------------------------------------------
# with_timeout seconds cmd...: runs a command, giving up after the time when perl is available.
with_timeout() {
  local seconds="$1"
  shift
  if have perl; then perl -e 'alarm shift; exec @ARGV' "$seconds" "$@"; else "$@"; fi
}

doctor_pack() {
  local tool path recorded data legacy agent scope project file name want tools entries paths p probe shown got tested
  tools="$(pack_tools)"
  while IFS= read -r tool; do
    [ -n "$tool" ] || continue
    path="$(locate "$tool")"
    recorded="$(cfg_get ".tools[\"$tool\"]")"
    if [ -z "$path" ]; then
      report FAIL "$PACK" "$tool not found" "devkit install $PACK"
    else
      shown="$(pack_version "$path")"
      report OK "$PACK" "$tool $shown"
      got="$(semver_of "$shown")"
      tested="$(tested_version "$tool")"
      if [ -n "$got" ] && [ -n "$tested" ] && [ "$got" != "$tested" ]; then
        report WARN "$PACK" "$tool $got is not the tested version $tested" "devkit install $PACK --update"
      fi
      if [ -z "$recorded" ]; then
        report WARN "$PACK" "$tool path not recorded in config.json" "devkit install $PACK"
      elif [ ! -x "$recorded" ]; then
        report WARN "$PACK" "recorded path for $tool is gone: $recorded" "devkit install $PACK"
      fi
      if [ "$DEEP" = "1" ] && ! probe with_timeout 10 "$path" --version >/dev/null 2>&1 && ! probe with_timeout 10 "$path" --help >/dev/null 2>&1; then
        report FAIL "$PACK" "$tool does not start" "reinstall: devkit install $PACK"
      fi
    fi
  done <<<"$tools"
  pack_check_tool
  data="$(cfg_get ".data[\"$PACK\"]")"
  if [ -n "$data" ]; then
    if [ -d "$data" ]; then report OK "$PACK" "data in $data"; else report WARN "$PACK" "data folder missing: $data" "devkit install $PACK"; fi
  fi
  legacy="$(pack_legacy_dir)"
  if [ -n "$legacy" ] && [ -d "$legacy" ] && [ "$data" != "$legacy" ] && [ -n "$(pack_data_name)" ]; then
    report WARN "$PACK" "old data still in $legacy" "devkit install $PACK --migrate"
  fi
  entries="$(state_entries "$PACK")"
  while IFS=$'\037' read -r agent scope project file name; do
    [ -n "$agent" ] || continue
    if [ -n "$AGENTS" ]; then case " $AGENTS " in *" $agent "*) ;; *) continue ;; esac fi
    if [ "$file" = "-" ]; then
      if [ "$(type -t pack_check_agent)" = "function" ]; then
        pack_check_agent "$agent" "$scope"
      else
        report OK "$PACK" "$agent ($scope): set up by the tool's own setup"
      fi
    elif agent_has_entry "$agent" "$file" "$name"; then
      report OK "$PACK" "$agent ($scope): entry $name in $file"
    else
      report WARN "$PACK" "$agent ($scope): entry $name missing from $file" "devkit install $PACK --$agent $(scope_flags "$scope" "$project")"
    fi
  done <<<"$entries"
  for want in $AGENTS; do
    if ! printf '%s\n' "$entries" | awk -F'\037' -v a="$want" '$1 == a { found = 1 } END { exit !found }'; then
      report WARN "$PACK" "not configured for $want" "devkit install $PACK --$want $(scope_flags "" "$PROJECT")"
    fi
  done
  if [ -n "$PROJECT" ] && is_git_repo "$PROJECT"; then
    paths="$(pack_project_paths)"
    while IFS= read -r p; do
      [ -n "$p" ] || continue
      probe="$p"
      case "$p" in */) probe="${p}x" ;; esac
      if git -C "$PROJECT" check-ignore -q -- "$probe" 2>/dev/null; then
        report OK "$PACK" "$p is git-ignored in $PROJECT"
      elif [ -n "$(git -C "$PROJECT" ls-files -- "$p" | head -n 1)" ]; then
        report WARN "$PACK" "$p is tracked by git" "git rm -r --cached $p"
      else
        report WARN "$PACK" "$p is not git-ignored" "devkit install $PACK --project $PROJECT"
      fi
    done <<<"$paths"
  fi
  [ "$DEEP" = "1" ] && pack_doctor_extra
  return 0
}

# scope_flags scope project: the flags that put an install back where doctor found the entry.
scope_flags() {
  if [ -n "$2" ]; then
    printf -- '--project %s' "$2"
  elif [ "$1" = "global" ] || [ -z "$1" ]; then
    if [ "$(pack_default_scope)" = "global" ] || [ "$1" = "global" ]; then printf -- '--global'; fi
  fi
}

doctor_all() {
  local p
  for p in $SELECTED; do
    pack_load "$p"
    doctor_pack
  done
  if [ "$CHECK_PATHS" = "1" ]; then doctor_paths; fi
}

# doctor_fix: runs the "devkit install ..." hints doctor printed, once each. Other hints stay manual.
doctor_fix() {
  local hint args seen="" manual=""
  while IFS= read -r hint; do
    [ -n "$hint" ] || continue
    case "$seen" in *"|$hint|"*) continue ;; esac
    seen="$seen|$hint|"
    case "$hint" in
      "devkit install "*)
        info "fix: $hint"
        read -r -a args <<<"${hint#devkit }"
        args+=(--yes)
        is_dry && args+=(--dry-run)
        "$DEVKIT_ROOT/devkit" "${args[@]}" </dev/null || warn "the fix did not finish: $hint"
        ;;
      *) manual="$manual$hint"$'\n' ;;
    esac
  done <<<"$FIX_HINTS"
  if [ -n "$manual" ]; then
    info "To do by hand:"
    printf '%s' "$manual" | awk '!s[$0]++ { print "  " $0 }'
  fi
}

cmd_doctor() {
  command -v jq >/dev/null 2>&1 || die "jq is required (brew install jq)"
  FIX_HINTS=""
  if [ "$FIX" = "1" ]; then
    local saved_json="$JSON_OUT"
    JSON_OUT=0
    doctor_all
    if [ -n "$FIX_HINTS" ]; then
      info ""
      doctor_fix
      info ""
      info "Checking again:"
    else
      info "Nothing to fix."
    fi
    JSON_OUT="$saved_json"
    DEVKIT_EXIT=0
    JSON_ROWS=""
    FIX_HINTS=""
  fi
  doctor_all
  if [ "$JSON_OUT" = "1" ]; then printf '%s' "$JSON_ROWS" | jq -s .; fi
  return "$DEVKIT_EXIT"
}

# ---- list --------------------------------------------------------------------
cmd_list() {
  command -v jq >/dev/null 2>&1 || die "jq is required (brew install jq)"
  if [ "$SELECTED" = "plugins" ]; then # devkit list plugins: one row per plugin and agent
    pack_load plugins
    plugins_list
    return 0
  fi
  local p tool path n rows=""
  for p in $PACKS; do
    pack_load "$p"
    tool="$(pack_main_tool)"
    path=""
    [ -n "$tool" ] && path="$(locate "$tool")"
    n="$(state_entries "$p" | grep -c . || true)"
    rows="$rows$(jq -cn --arg p "$p" --arg t "$tool" --arg v "$([ -n "$path" ] && pack_version "$path")" \
      --arg d "$(cfg_get ".data[\"$p\"]")" --arg s "$(pack_default_scope)" --argjson n "${n:-0}" --arg x "$(pack_describe)" \
      '{pack:$p,tool:$t,version:$v,installed:($v != "" or ($t == "" and $n > 0)),scope:$s,entries:$n,data:$d,description:$x}')"$'\n'
  done
  if [ "$JSON_OUT" = "1" ]; then
    printf '%s' "$rows" | jq -s .
    return 0
  fi
  printf '%s\n' "$rows" | jq -r '[.pack, (if .installed then "installed" else "missing" end), .scope, (.entries|tostring)+" entries", (.version // ""), .description] | @tsv' |
    awk -F'\t' 'NF { printf "%-13s %-10s %-8s %-10s %s\n", $1, $2, $3, $4, $6 }'
}
