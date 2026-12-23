#!/usr/bin/env bash
# shellcheck disable=SC2016 # the jq filters use $variables on purpose
# The status line of the agents. The content comes from elsewhere; devkit only writes the setting.
#   claude  settings.json "statusLine": runs claude-statusline.ts from the usage-sidebar sources (a copy of its own).
#   codex   config.toml [tui] status_line: a list of Codex's built-in items, inside a "# >>> devkit:statusline >>>" block.
#   opencode  nothing to write: its footer and the usage sidebar are its status.
# Rules (the same as for MCP entries): a setting of the user's own is left alone unless --force; devkit records what it
# wrote (state.json ".statusline[agent]") and `uninstall`/`disable` take it out again, putting the user's setting back.
# Used by the plugins pack, where "statusline" is a plugin of kind "setting".

STATUSLINE_MIN_NODE=24.0.0
# Items of Codex's /statusline picker (checked against Codex 0.177.4): model, context, 5 hour and weekly limit, git branch.
CODEX_STATUS_ITEMS='["model-with-reasoning","context-remaining","five-hour-limit","weekly-limit","git-branch"]'
SL_BEGIN="# >>> devkit:statusline >>>"
SL_END="# <<< devkit:statusline <<<"
SL_REPLACED="#devkit-replaced# "

sl_claude_file() { printf '%s/settings.json' "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; }
sl_codex_file() { agent_file codex global ""; }
sl_claude_copy() { plugin_copy claude statusline; }

# ---- the record of what devkit wrote ---------------------------------------------
sl_record() { # agent -> the record as JSON, or empty
  [ -f "$(state_file)" ] || return 0
  jq -c --arg a "$1" '.statusline[$a] // empty' "$(state_file)" 2>/dev/null || true
}
sl_record_set() { json_update "$(state_file)" '.statusline[$a] = $v' --arg a "$1" --argjson v "$2"; }
sl_record_clear() {
  [ -f "$(state_file)" ] || return 0
  json_update "$(state_file)" 'if has("statusline") then del(.statusline[$a]) else . end' --arg a "$1"
}

# sl_present agent: devkit has set the status line for this agent up.
sl_present() { [ -n "$(sl_record "$1")" ]; }

sl_node_version() {
  have node || return 0
  node -p 'process.versions.node' 2>/dev/null || true
}
sl_node_ok() {
  local v
  v="$(sl_node_version)"
  [ -z "$v" ] || version_ge "$v" "$STATUSLINE_MIN_NODE"
}

# ---- Claude Code -------------------------------------------------------------------
# sl_claude_command: the command Claude Code runs. Quoted only when a path has a space.
sl_claude_command() {
  local node script
  node="$(command -v node)"
  script="$(sl_claude_copy)/claude-statusline.ts"
  case "$node$script" in
    *" "*) printf '"%s" "%s"' "$node" "$script" ;;
    *) printf '%s %s' "$node" "$script" ;;
  esac
}

sl_claude_install() {
  local file cmd current rec own=0 previous="null"
  if ! have node; then
    warn "$PACK  claude: the status line needs Node $STATUSLINE_MIN_NODE or newer; node was not found"
    return 0
  fi
  if ! sl_node_ok; then
    warn "$PACK  claude: status line skipped: it needs Node $STATUSLINE_MIN_NODE or newer; this machine has $(sl_node_version). Upgrade Node, then run: devkit install plugins statusline --claude"
    return 0
  fi
  file="$(sl_claude_file)"
  if ! json_valid "$file"; then
    warn "$PACK  claude: $file is not plain JSON; the status line was not set. Add statusLine by hand."
    return 0
  fi
  cmd="$(sl_claude_command)"
  current=""
  if [ -f "$file" ]; then current="$(jq -c '.statusLine // empty' "$file" 2>/dev/null || true)"; fi
  rec="$(sl_record claude)"
  if [ -n "$current" ]; then
    if [ -n "$rec" ] && [ "$(jq -r '.command' <<<"$rec")" = "$(jq -r '.command // empty' <<<"$current")" ]; then
      own=1
      previous="$(jq -c '.previous' <<<"$rec")"
    elif [ "$FORCE" = "1" ]; then
      previous="$current"
    else
      warn "$PACK  claude: you already have a statusLine ($(jq -r '.command // "custom"' <<<"$current" | cut -c1-80)); left alone. To use devkit's: devkit install plugins statusline --claude --force (your setting is restored by uninstall)"
      return 0
    fi
  fi
  # a copy of the usage-sidebar sources of its own, so removing the OpenCode plugin cannot break it
  run copy_plugin "$(plugins_src)/opencode/usage-sidebar" "$(sl_claude_copy)"
  json_update "$file" '.statusLine = {type:"command", command:$c}' --arg c "$cmd"
  sl_record_set claude "$(jq -cn --arg c "$cmd" --argjson p "$previous" '{command:$c, previous:$p}')"
  if is_dry; then
    plan "$PACK  claude: would set statusLine in $file"
  elif [ "$own" = "1" ]; then
    ok "$PACK  claude: status line up to date"
  else
    ok "$PACK  claude: status line -> $file"
  fi
}

sl_claude_remove() {
  local rec file current previous
  rec="$(sl_record claude)"
  [ -n "$rec" ] || return 0
  file="$(sl_claude_file)"
  if [ -f "$file" ] && json_valid "$file"; then
    current="$(jq -r '.statusLine.command // empty' "$file")"
    if [ "$current" = "$(jq -r '.command' <<<"$rec")" ]; then
      previous="$(jq -c '.previous' <<<"$rec")"
      if [ "$previous" = "null" ]; then
        json_update "$file" 'del(.statusLine)'
      else
        json_update "$file" '.statusLine = $p' --argjson p "$previous"
        info "$PACK  claude: your own statusLine is back"
      fi
    else
      info "$PACK  claude: statusLine was changed since devkit set it; left as it is"
    fi
  fi
  run rm -rf "$(sl_claude_copy)"
  sl_record_clear claude
}

# ---- Codex -------------------------------------------------------------------------
# sl_codex_user_line file: the user's own status_line setting (outside devkit's block), or empty.
sl_codex_user_line() {
  [ -f "$1" ] || return 0
  toml_strip "$1" statusline | grep -E '^[[:space:]]*(tui\.)?status_line[[:space:]]*=' | head -n 1 || true
}

# sl_codex_render file replace: the new file content. replace=1 comments out the user's own status_line.
sl_codex_render() {
  local file="$1" replace="$2" tmp
  tmp="$(mktemp)"
  if [ -f "$file" ]; then toml_strip "$file" statusline >"$tmp"; else : >"$tmp"; fi
  if [ "$replace" = "1" ]; then
    sed -E "s/^([[:space:]]*(tui\\.)?status_line[[:space:]]*=)/$SL_REPLACED\\1/" "$tmp" >"$tmp.2" && mv "$tmp.2" "$tmp"
  fi
  if grep -qE '^\[tui\][[:space:]]*(#.*)?$' "$tmp"; then
    # the table exists: put the key right under its header
    awk -v b="$SL_BEGIN" -v e="$SL_END" -v items="$CODEX_STATUS_ITEMS" '
      { print }
      !done && $0 ~ /^\[tui\][ \t]*(#.*)?$/ { print b; print "status_line = " items; print e; done = 1 }' "$tmp"
  else
    cat "$tmp"
    [ ! -s "$tmp" ] || printf '\n'
    printf '%s\n[tui]\nstatus_line = %s\n%s\n' "$SL_BEGIN" "$CODEX_STATUS_ITEMS" "$SL_END"
  fi
  rm -f "$tmp" "$tmp.2"
}

sl_codex_install() {
  local file user out
  file="$(sl_codex_file)"
  user="$(sl_codex_user_line "$file")"
  if [ -n "$user" ] && [ "$FORCE" != "1" ]; then
    warn "$PACK  codex: you already have a status_line ($(printf '%s' "$user" | cut -c1-70)); left alone. To use devkit's: devkit install plugins statusline --codex --force (it is commented out, and restored by uninstall)"
    return 0
  fi
  if is_dry; then
    plan "$PACK  codex: would set [tui] status_line in $file"
    return 0
  fi
  mkdir -p "$(dirname "$file")"
  out="$(mktemp "${file}.XXXXXX")"
  sl_codex_render "$file" "$([ -n "$user" ] && echo 1 || echo 0)" >"$out"
  if [ -f "$file" ] && cmp -s "$file" "$out"; then
    rm -f "$out"
  else
    backup_file "$file"
    mv "$out" "$file"
  fi
  sl_record_set codex "$(jq -cn --argjson i "$CODEX_STATUS_ITEMS" '{items:$i}')"
  ok "$PACK  codex: [tui] status_line -> $file"
}

sl_codex_remove() {
  local file out
  sl_present codex || return 0
  file="$(sl_codex_file)"
  if [ -f "$file" ] && ! is_dry; then
    out="$(mktemp "${file}.XXXXXX")"
    toml_strip "$file" statusline | sed "s/^$SL_REPLACED//" >"$out"
    backup_file "$file"
    mv "$out" "$file"
  elif is_dry; then
    plan "$PACK  codex: would remove the status_line block from $file"
  fi
  sl_record_clear codex
}

# ---- the plugin hooks (see packs/plugins.sh) -----------------------------------------
sl_install() { # agent
  case "$1" in
    claude) sl_claude_install ;;
    codex) sl_codex_install ;;
    *) info "$PACK  $1 has no status line setting to write" ;;
  esac
}
sl_remove() { # agent
  case "$1" in
    claude) sl_claude_remove ;;
    codex) sl_codex_remove ;;
  esac
}
# sl_status agent: installed | not listed | not installed (the words `list plugins` uses)
sl_status() {
  local rec cur
  rec="$(sl_record "$1")"
  [ -n "$rec" ] || {
    printf 'not installed'
    return 0
  }
  case "$1" in
    claude)
      cur="$(jq -r '.statusLine.command // empty' "$(sl_claude_file)" 2>/dev/null || true)"
      if [ "$cur" = "$(jq -r '.command' <<<"$rec")" ]; then printf 'installed'; else printf 'not listed'; fi
      ;;
    codex)
      if [ -f "$(sl_codex_file)" ] && grep -qF "$SL_BEGIN" "$(sl_codex_file)"; then printf 'installed'; else printf 'not listed'; fi
      ;;
  esac
}
# sl_check agent: doctor rows
sl_check() {
  local agent="$1" status current
  status="$(sl_status "$agent")"
  case "$status" in
    installed)
      report OK "$PACK" "$agent: status line is set by devkit"
      if [ "$agent" = "claude" ] && ! sl_node_ok; then
        report WARN "$PACK" "claude: the status line needs Node $STATUSLINE_MIN_NODE or newer; this machine has $(sl_node_version)" "install a newer Node"
      fi
      ;;
    "not listed") report WARN "$PACK" "$agent: the status line was changed after devkit set it" "devkit install plugins statusline --$agent --force" ;;
    *)
      current=""
      if [ "$agent" = "claude" ]; then current="$(jq -r '.statusLine.command // empty' "$(sl_claude_file)" 2>/dev/null || true)"; fi
      if [ "$agent" = "codex" ]; then current="$(sl_codex_user_line "$(sl_codex_file)")"; fi
      if [ -n "$current" ]; then
        report OK "$PACK" "$agent: your own status line is kept"
      else
        report WARN "$PACK" "$agent: no status line" "devkit install plugins statusline --$agent"
      fi
      ;;
  esac
}
