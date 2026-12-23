#!/usr/bin/env bash
# shellcheck disable=SC2016 # the jq filters use $variables on purpose
# Plugins: the OpenCode and Claude Code plugins from this repository.
# Each plugin is copied to <devkit home>/plugins/<agent>/<name>, so moving or deleting the checkout breaks nothing.
#   OpenCode: a file:// entry in opencode.json (server plugins) or cli.json (terminal UI plugins), key "plugins".
#   Claude Code: a local marketplace plus `claude plugin install`; the language is set as a plugin option.
#
# PLUGIN_REGISTRY is the one list of plugins ("agent:name:kind"). install, uninstall, enable, disable,
# doctor and list all read it; a test keeps it in step with the folders under plugins/.
# Kind "setting" is not a folder but a line in the agent's own settings (lib/statusline.sh): the status line.
# State: <devkit home>/state.json keeps ".plugins[agent][name]" = "disabled" or "skipped".
# A disabled or skipped plugin stays that way when `install plugins` runs again.
PLUGIN_REGISTRY="opencode:ssh-manager:server opencode:usage-sidebar:server \
opencode:agents-sidebar:tui opencode:beads-sidebar:tui opencode:project-memory:tui opencode:ssh-sidebar:tui opencode:worktree-sidebar:tui \
opencode:task-tracker:server opencode:tasks-sidebar:tui \
claude:mask:plugin claude:task-tracker:plugin claude:token-saver:plugin codex:task-tracker:plugin \
claude:statusline:setting codex:statusline:setting"
# Set by the entry script: the plugin names given on the command line, and --skip.
PLUGIN_NAMES="${PLUGIN_NAMES:-}"
PLUGIN_SKIP="${PLUGIN_SKIP:-}"

pack_describe() { echo "Ready-made plugins for OpenCode, Claude Code and Codex"; }
pack_default_scope() { echo global; }
pack_hint() { echo "restart OpenCode, Claude Code and Codex to load the plugins"; }

plugins_src() { (cd "$DEVKIT_ROOT/../plugins" 2>/dev/null && pwd -P); }
plugins_dir() { printf '%s/plugins' "$(devkit_home)"; }
oc_config_dir() { dirname "$(agent_file opencode global "")"; }
plugin_copy() { printf '%s/%s/%s' "$(plugins_dir)" "$1" "$2"; } # agent name

# ---- registry ---------------------------------------------------------------
# plugins_of agent: the plugin names this repository has for the agent.
plugins_of() {
  local e
  for e in $PLUGIN_REGISTRY; do
    case "$e" in "$1":*)
      e="${e#*:}"
      printf '%s ' "${e%%:*}"
      ;;
    esac
  done
}
plugin_names_all() {
  local e
  for e in $PLUGIN_REGISTRY; do
    e="${e#*:}"
    printf '%s ' "${e%%:*}"
  done
}
plugin_known() { case " $(plugin_names_all) " in *" $1 "*) return 0 ;; *) return 1 ;; esac }
plugin_has() { case " $(plugins_of "$1") " in *" $2 "*) return 0 ;; *) return 1 ;; esac } # agent name
plugin_kind() {
  local e
  for e in $PLUGIN_REGISTRY; do
    case "$e" in *":$1:"*)
      printf '%s' "${e##*:}"
      return 0
      ;;
    esac
  done
}
plugin_is_setting() { [ "$(plugin_kind "$1")" = "setting" ]; }
# plugin_present agent name: it is set up (a copy on disk, or the recorded setting).
plugin_present() {
  if plugin_is_setting "$2"; then sl_present "$1"; else [ -d "$(plugin_copy "$1" "$2")" ]; fi
}
# plugin_wanted name: no names given means every plugin.
plugin_wanted() {
  [ -n "$PLUGIN_NAMES" ] || return 0
  case " $PLUGIN_NAMES " in *" $1 "*) return 0 ;; *) return 1 ;; esac
}
plugin_skipped_now() { case " $PLUGIN_SKIP " in *" $1 "*) return 0 ;; *) return 1 ;; esac }
# plugins_selected agent: the agent's plugins that this run is about.
plugins_selected() {
  local name
  for name in $(plugins_of "$1"); do plugin_wanted "$name" && printf '%s ' "$name"; done
  return 0
}

# ---- disabled / skipped state -----------------------------------------------
plugin_flag() { # agent name -> disabled | skipped | empty
  [ -f "$(state_file)" ] || return 0
  jq -r --arg a "$1" --arg n "$2" '.plugins[$a][$n] // empty' "$(state_file)" 2>/dev/null || true
}
plugin_flag_set() { json_update "$(state_file)" '.plugins[$a][$n] = $v' --arg a "$1" --arg n "$2" --arg v "$3"; }
plugin_flag_clear() {
  [ -f "$(state_file)" ] || return 0
  json_update "$(state_file)" 'if (.plugins[$a] // null) != null then del(.plugins[$a][$n]) else . end' --arg a "$1" --arg n "$2"
}
plugin_flags_clear_agent() {
  [ -f "$(state_file)" ] || return 0
  json_update "$(state_file)" 'if has("plugins") then del(.plugins[$a]) else . end' --arg a "$1"
}

# ---- OpenCode -----------------------------------------------------------------
# oc_file_for name: the OpenCode file that lists the plugin.
oc_file_for() {
  case "$(plugin_kind "$1")" in
    server) printf '%s/opencode.json' "$(oc_config_dir)" ;;
    *) printf '%s/cli.json' "$(oc_config_dir)" ;;
  esac
}
oc_schema_for() {
  case "$1" in
    */cli.json) echo "https://opencode.ai/v2/cli.json" ;;
    *) echo "https://opencode.ai/config.json" ;;
  esac
}

# copy_plugin from to: a clean copy without dependencies or coverage output.
copy_plugin() {
  rm -rf "$2" && mkdir -p "$2" && (cd "$1" && tar --exclude=node_modules --exclude=coverage --exclude=.git -cf - .) | (cd "$2" && tar -xf -)
}

# install_deps dir: production dependencies, when the plugin has any.
install_deps() {
  local dir="$1" cmd=install
  [ -f "$dir/package.json" ] || return 0
  [ "$(jq '(.dependencies // {}) | length' "$dir/package.json")" -gt 0 ] || return 0
  have npm || {
    warn "$PACK  npm is needed for the dependencies of $(basename "$dir")"
    return 0
  }
  [ -f "$dir/package-lock.json" ] && cmd=ci
  (cd "$dir" && npm "$cmd" --omit=dev --ignore-scripts --no-audit --no-fund --silent)
}

# oc_old_entries name file: entries for this plugin that point outside the devkit folder (an older checkout).
oc_old_entries() {
  [ -f "$2" ] || return 0
  jq -r --arg n "$1" --arg d "file://$(plugins_dir)/" '
    (.plugins // [])[] | strings | select(startswith("file://")) | select(startswith($d) | not)
    | select((sub("/$"; "") | split("/") | last | sub("^opencode-"; "")) == $n)' "$2" 2>/dev/null || true
}

# oc_add_plugin name mode: mode "off" updates the copy but leaves the plugin out of the config.
oc_add_plugin() {
  local name="$1" mode="${2:-on}" file dst src old o
  file="$(oc_file_for "$name")"
  dst="$(plugin_copy opencode "$name")"
  src="$(plugins_src)/opencode/$name"
  [ -d "$src" ] || {
    warn "$PACK  $name not found in $src"
    return 0
  }
  old="$(oc_old_entries "$name" "$file")"
  if [ -n "$old" ]; then
    if [ "$MIGRATE" = "1" ]; then
      while IFS= read -r o; do
        [ -n "$o" ] || continue
        json_update "$file" '.plugins |= map(select(. != $o))' --arg o "$o"
        info "$PACK  opencode: replaced the old entry $o (the folder itself is untouched)"
      done <<<"$old"
    else
      warn "$PACK  opencode: $name is already configured from an older folder ($(printf '%s' "$old" | head -n 1)); it would load twice, so it is skipped. To switch: devkit install plugins --opencode --migrate"
      return 0
    fi
  fi
  run copy_plugin "$src" "$dst"
  run install_deps "$dst"
  if [ "$mode" = "off" ]; then
    info "$PACK  opencode: $name updated, left disabled"
    return 0
  fi
  json_update "$file" '(.["$schema"] //= $s) | .plugins = ((.plugins // []) | if index($p) then . else . + [$p] end)' \
    --arg s "$(oc_schema_for "$file")" --arg p "file://$dst"
  if is_dry; then plan "$PACK  opencode: would add $name to $file"; else ok "$PACK  opencode: $name -> $(basename "$file")"; fi
}

# oc_remove_entry name: takes the plugin out of the OpenCode config; the copy stays.
oc_remove_entry() {
  local file
  file="$(oc_file_for "$1")"
  [ -f "$file" ] || return 0
  json_update "$file" 'if has("plugins") then .plugins |= map(select(. != $p)) else . end' --arg p "file://$(plugin_copy opencode "$1")"
}

# ---- Claude Code --------------------------------------------------------------
claude_marketplace() { jq -r .name "$(plugins_src)/claude/$1/.claude-plugin/marketplace.json"; }

# claude_marketplace_source name: where Claude Code got the marketplace from ("directory:<path>", "github:<repo>"), or empty.
claude_marketplace_source() {
  local file="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/known_marketplaces.json"
  [ -f "$file" ] || return 0
  jq -r --arg m "$1" '.[$m].source // empty | if .source == "directory" then "directory:" + (.path // "")
    elif .source == "github" then "github:" + (.repo // "") else (.source // "") + ":" end' "$file" 2>/dev/null || true
}

# claude_is_disabled name@marketplace: the Claude CLI lists the plugin as disabled.
claude_is_disabled() {
  claude plugin list 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g' | grep -A4 -F "$1" | grep -qi 'disabled'
}

# claude_add_plugin name mode: mode "off" leaves the plugin disabled, "reenable" turns a disabled one back on.
claude_add_plugin() {
  local name="$1" mode="${2:-on}" mk dst src
  src="$(plugins_src)/claude/$name"
  dst="$(plugin_copy claude "$name")"
  [ -d "$src" ] || {
    warn "$PACK  $name not found in $src"
    return 0
  }
  mk="$(claude_marketplace "$name")"
  run copy_plugin "$src" "$dst"
  local listed=0 source real
  claude plugin marketplace list 2>/dev/null | grep -q "$mk" && listed=1
  if [ "$listed" = "1" ]; then
    # A marketplace with this name that comes from somewhere else (an old checkout, GitHub, a deleted folder)
    # keeps feeding Claude Code the old plugin; --migrate swaps it for the devkit copy.
    source="$(claude_marketplace_source "$mk")"
    real="$(cd "$dst" 2>/dev/null && pwd -P || printf '%s' "$dst")"
    if [ -n "$source" ] && [ "$source" != "directory:$dst" ] && [ "$source" != "directory:$real" ]; then
      if [ "$MIGRATE" = "1" ]; then
        info "$PACK  claude: replacing the marketplace $mk (it came from ${source#directory:})"
        run claude plugin marketplace remove "$mk" >/dev/null 2>&1 || warn "$PACK  claude: could not remove the old marketplace $mk"
        listed=0
      else
        warn "$PACK  claude: the marketplace $mk comes from ${source#directory:}, not the devkit copy. To switch: devkit install plugins $name --claude --migrate"
      fi
    fi
  fi
  if [ "$listed" = "0" ]; then
    run claude plugin marketplace add "$dst" || {
      warn "$PACK  claude: could not add the marketplace for $name"
      return 0
    }
  fi
  if claude plugin list 2>/dev/null | grep -q "$name@$mk"; then
    run claude plugin update "$name@$mk" >/dev/null 2>&1 || true
  else
    run claude plugin install "$name@$mk" || {
      warn "$PACK  claude: could not install $name"
      return 0
    }
  fi
  if ! is_dry && [ -n "$(cfg_get '.lang')" ]; then
    printf '{"lang":"%s"}' "$(cfg_get '.lang')" | claude plugin configure "$name@$mk" --values-stdin >/dev/null 2>&1 || true
  fi
  case "$mode" in
    off)
      # `claude plugin disable` fails on a plugin that is already off, which is fine here
      claude_is_disabled "$name@$mk" || run claude plugin disable "$name@$mk" --scope user >/dev/null 2>&1 || warn "$PACK  claude: could not disable $name"
      ;;
    reenable) run claude plugin enable "$name@$mk" --scope user >/dev/null 2>&1 || warn "$PACK  claude: could not enable $name" ;;
  esac
  if [ "$mode" = "off" ]; then
    info "$PACK  claude: $name updated, left disabled"
  elif is_dry; then
    plan "$PACK  claude: would install $name"
  else
    ok "$PACK  claude: $name ($mk)"
  fi
}

# ---- Codex: a local marketplace under ~/.devkit/plugins/codex, one folder per plugin ----------
CODEX_MARKETPLACE=devkit
# node_major: the major version of the Node on PATH, 0 when there is none.
node_major() {
  local v
  v="$(node -p 'process.versions.node' 2>/dev/null || echo 0)"
  printf '%s' "${v%%.*}"
}
# codex_write_marketplace: lists every plugin folder in the marketplace root (Codex reads .agents/plugins/marketplace.json).
codex_write_marketplace() {
  local root dir names=""
  root="$(plugins_dir)/codex"
  for dir in "$root"/*/; do
    [ -f "${dir}.codex-plugin/plugin.json" ] || continue
    names="$names $(basename "$dir")"
  done
  is_dry && return 0
  mkdir -p "$root/.agents/plugins"
  # shellcheck disable=SC2086 # the names are plain words, one per argument
  printf '%s\n' $names | jq -Rn --arg m "$CODEX_MARKETPLACE" '[inputs | select(. != "")] as $n | {name:$m, plugins: ($n | map({name:., source:{source:"local", path:("./" + .)}, policy:{installation:"AVAILABLE", authentication:"ON_USE"}, category:"Productivity"}))}' >"$root/.agents/plugins/marketplace.json"
}
codex_has_marketplace() { codex plugin marketplace list 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g' | grep -q "$CODEX_MARKETPLACE"; }
codex_plugin_installed() { codex plugin list 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g' | grep -E "^$1@$CODEX_MARKETPLACE " | grep -vq "not installed"; }
# codex_add_plugin name mode: copies the plugin, points its MCP server at the copy, adds the marketplace and installs it.
codex_add_plugin() {
  local name="$1" mode="${2:-on}" src dst mcp
  src="$(plugins_src)/codex/$name"
  dst="$(plugin_copy codex "$name")"
  [ -d "$src" ] || {
    warn "$PACK  $name not found in $src"
    return 0
  }
  have codex || {
    warn "$PACK  codex: the codex CLI was not found; install Codex first"
    return 0
  }
  if have node && [ "$(node_major)" -lt 24 ]; then
    warn "$PACK  codex: $name needs Node 24 or newer to run its server (found $(node --version))"
  fi
  run copy_plugin "$src" "$dst"
  if ! is_dry; then
    mcp="$dst/.mcp.json"
    jq --arg d "$dst" '.mcpServers |= with_entries(.value.args |= map(if startswith("./") then $d + "/" + .[2:] else . end))' "$mcp" >"$mcp.tmp" && mv "$mcp.tmp" "$mcp"
  fi
  codex_write_marketplace
  if [ "$mode" = "off" ]; then
    info "$PACK  codex: $name updated, left disabled"
    return 0
  fi
  if is_dry; then
    plan "$PACK  codex: would install $name"
    return 0
  fi
  codex_has_marketplace || run codex plugin marketplace add "$(plugins_dir)/codex" >/dev/null 2>&1 || {
    warn "$PACK  codex: could not add the marketplace for $name"
    return 0
  }
  # a copy that Codex installed earlier is a cached snapshot: remove it so the new files are used
  if codex_plugin_installed "$name"; then run codex plugin remove "$name@$CODEX_MARKETPLACE" >/dev/null 2>&1 || true; fi
  run codex plugin add "$name@$CODEX_MARKETPLACE" >/dev/null 2>&1 || {
    warn "$PACK  codex: could not install $name"
    return 0
  }
  ok "$PACK  codex: $name ($CODEX_MARKETPLACE)"
}
# codex_remove_plugin name: uninstalls it from Codex; the copy stays.
codex_remove_plugin() {
  have codex || return 0
  if codex_plugin_installed "$1"; then run codex plugin remove "$1@$CODEX_MARKETPLACE" >/dev/null 2>&1 || true; fi
  return 0
}
# codex_drop_marketplace: after the last plugin is gone.
codex_drop_marketplace() {
  have codex || return 0
  if codex_has_marketplace; then run codex plugin marketplace remove "$CODEX_MARKETPLACE" >/dev/null 2>&1 || true; fi
  return 0
}
# ---- one plugin, any agent ------------------------------------------------------
plugin_add() { # agent name mode
  if plugin_is_setting "$2"; then
    case "$3" in
      off) info "$PACK  $1: $2 left disabled" ;;
      *) sl_install "$1" ;;
    esac
    return 0
  fi
  case "$1" in
    opencode) oc_add_plugin "$2" "$3" ;;
    claude) claude_add_plugin "$2" "$3" ;;
    codex) codex_add_plugin "$2" "$3" ;;
  esac
}

# plugin_turn_off agent name: the plugin stays installed but no longer loads.
plugin_turn_off() {
  local mk
  if plugin_is_setting "$2"; then
    sl_remove "$1"
    return 0
  fi
  case "$1" in
    opencode) oc_remove_entry "$2" ;;
    claude)
      mk="$(claude_marketplace "$2")"
      run claude plugin disable "$2@$mk" --scope user >/dev/null 2>&1 || return 1
      ;;
    codex) codex_remove_plugin "$2" ;;
  esac
}

# plugin_install_one agent name: install honouring --skip and what was disabled or skipped before.
plugin_install_one() {
  local agent="$1" name="$2" flag mode=on
  flag="$(plugin_flag "$agent" "$name")"
  if plugin_skipped_now "$name"; then
    if plugin_present "$agent" "$name"; then
      info "$PACK  $agent: $name is installed; --skip leaves it as it is"
    else
      plugin_flag_set "$agent" "$name" skipped
      info "$PACK  $agent: $name skipped"
    fi
    return 0
  fi
  if [ "$flag" = "skipped" ]; then
    if [ -n "$PLUGIN_NAMES" ]; then
      plugin_flag_clear "$agent" "$name"
    else
      info "$PACK  $agent: $name was skipped earlier and stays out. To install it: devkit install plugins $name --$agent"
      return 0
    fi
  fi
  if [ "$flag" = "disabled" ]; then
    mode=off
    info "$PACK  $agent: $name is disabled and stays off. To turn it on: devkit enable plugins $name --$agent"
  fi
  plugin_add "$agent" "$name" "$mode"
}

# plugin_remove_one agent name: removes the plugin and its copy, nothing else.
plugin_remove_one() {
  local agent="$1" name="$2" mk
  if plugin_is_setting "$name"; then
    sl_remove "$agent"
    plugin_flag_clear "$agent" "$name"
    if is_dry; then plan "$PACK  $agent: would remove $name"; else ok "$PACK  $agent: removed $name"; fi
    return 0
  fi
  case "$agent" in
    opencode) oc_remove_entry "$name" ;;
    claude)
      if have claude; then
        mk="$(claude_marketplace "$name" 2>/dev/null || true)"
        if [ -n "$mk" ]; then
          run claude plugin uninstall "$name@$mk" >/dev/null 2>&1 || true
          run claude plugin marketplace remove "$mk" >/dev/null 2>&1 || true
        fi
      fi
      ;;
    codex) codex_remove_plugin "$name" ;;
  esac
  run rm -rf "$(plugin_copy "$agent" "$name")"
  if [ "$agent" = "codex" ]; then
    codex_write_marketplace
    [ -n "$(find "$(plugins_dir)/codex" -mindepth 1 -maxdepth 1 -type d -name '[!.]*' 2>/dev/null | head -n 1)" ] || codex_drop_marketplace
  fi
  plugin_flag_clear "$agent" "$name"
  if is_dry; then plan "$PACK  $agent: would remove $name"; else ok "$PACK  $agent: removed $name"; fi
}

# plugin_toggle_one verb agent name: verb is enable or disable.
plugin_toggle_one() {
  local verb="$1" agent="$2" name="$3" flag mode=on
  flag="$(plugin_flag "$agent" "$name")"
  if [ "$verb" = "disable" ]; then
    if [ "$flag" = "disabled" ]; then
      info "$PACK  $agent: $name is already disabled"
      return 0
    fi
    if ! plugin_present "$agent" "$name"; then
      if [ "$flag" = "skipped" ]; then
        info "$PACK  $agent: $name is not installed (skipped); nothing to disable"
      else
        warn "$PACK  $agent: $name is not installed; nothing to disable"
      fi
      return 0
    fi
    plugin_turn_off "$agent" "$name" || {
      warn "$PACK  $agent: could not disable $name"
      return 0
    }
    plugin_flag_set "$agent" "$name" disabled
    if is_dry; then plan "$PACK  $agent: would disable $name"; else ok "$PACK  $agent: $name disabled"; fi
    return 0
  fi
  [ "$flag" = "disabled" ] && mode=reenable
  plugin_flag_clear "$agent" "$name"
  plugin_add "$agent" "$name" "$mode"
  state_add "$PACK" "$agent" global "" "-" "$PACK"
  if is_dry; then plan "$PACK  $agent: would enable $name"; else ok "$PACK  $agent: $name enabled"; fi
}

# plugins_toggle verb: devkit enable|disable plugins <name>... | all [agent flags]
# Without agent flags it acts for every agent that has the plugin.
plugins_toggle() {
  local verb="$1" targets agent name names explicit=0
  targets="$AGENTS"
  if [ -n "$targets" ]; then explicit=1; else targets="opencode claude codex"; fi
  names="${PLUGIN_NAMES:-$(plugin_names_all)}"
  for agent in $targets; do
    if [ "$agent" = "claude" ] && ! have claude; then
      warn "$PACK  the claude CLI was not found; install Claude Code first"
      continue
    fi
    for name in $names; do
      if plugin_has "$agent" "$name"; then
        plugin_toggle_one "$verb" "$agent" "$name"
      elif [ "$explicit" = "1" ] && [ -n "$PLUGIN_NAMES" ]; then
        warn "$PACK  $agent has no plugin named $name"
      fi
    done
  done
}

# plugin_status agent name: installed | not listed | disabled | skipped | not installed
plugin_status() {
  local agent="$1" name="$2" flag file
  flag="$(plugin_flag "$agent" "$name")"
  [ -z "$flag" ] || {
    printf '%s' "$flag"
    return 0
  }
  if plugin_is_setting "$name"; then
    sl_status "$agent"
    return 0
  fi
  [ -d "$(plugin_copy "$agent" "$name")" ] || {
    printf 'not installed'
    return 0
  }
  if [ "$agent" = "opencode" ]; then
    file="$(oc_file_for "$name")"
    if jq -e --arg p "file://$(plugin_copy opencode "$name")" '(.plugins // []) | index($p)' "$file" >/dev/null 2>&1; then
      printf 'installed'
    else
      printf 'not listed'
    fi
  elif [ "$agent" = "codex" ]; then
    if have codex && codex_plugin_installed "$name"; then printf 'installed'; else printf 'not listed'; fi
  else
    printf 'installed'
  fi
}

# plugins_list: devkit list plugins [agent flags] [--json]
plugins_list() {
  local targets agent name rows="" status
  targets="${AGENTS:-opencode claude codex}"
  for agent in $targets; do
    for name in $(plugins_of "$agent"); do
      plugin_wanted "$name" || continue
      status="$(plugin_status "$agent" "$name")"
      rows="$rows$(jq -cn --arg a "$agent" --arg n "$name" --arg k "$(plugin_kind "$name")" --arg s "$status" '{agent:$a,plugin:$n,kind:$k,status:$s}')"$'\n'
    done
  done
  if [ "$JSON_OUT" = "1" ]; then
    printf '%s' "$rows" | jq -s .
    return 0
  fi
  printf '%s' "$rows" | jq -r '[.agent, .plugin, .status] | @tsv' | awk -F'\t' '{ printf "%-9s %-18s %s\n", $1, $2, $3 }'
}

# ---- pack hooks ---------------------------------------------------------------------
pack_configure_agent() {
  local agent="$1" scope="$2" name list
  if [ "$scope" = "project" ]; then
    warn "$PACK  plugins are installed for your user, not per project; use --global"
    return 3
  fi
  case "$agent" in
    claude)
      have claude || {
        warn "$PACK  the claude CLI was not found; install Claude Code first"
        return 3
      }
      ;;
  esac
  list="$(plugins_selected "$agent")"
  if [ -z "$list" ]; then
    warn "$PACK  $agent has none of the named plugins ($PLUGIN_NAMES)"
    return 3
  fi
  for name in $list; do plugin_install_one "$agent" "$name"; done
  return 0
}

pack_unconfigure_agent() {
  local agent="$1" f name mk hit=0
  if [ -n "$PLUGIN_NAMES" ]; then
    for name in $PLUGIN_NAMES; do
      plugin_has "$agent" "$name" || continue
      hit=1
      plugin_remove_one "$agent" "$name"
    done
    [ "$hit" = "1" ] || return 3
    return 0
  fi
  sl_remove "$agent" # before the copies go: it puts the user's own status line back
  case "$agent" in
    opencode)
      for f in "$(oc_config_dir)/opencode.json" "$(oc_config_dir)/cli.json"; do
        [ -f "$f" ] || continue
        json_update "$f" 'if has("plugins") then .plugins |= map(select((type != "string") or (startswith($d) | not))) else . end' \
          --arg d "file://$(plugins_dir)/"
      done
      run rm -rf "$(plugins_dir)/opencode"
      ;;
    claude)
      if have claude; then
        for name in $(plugins_of claude); do
          mk="$(claude_marketplace "$name" 2>/dev/null || true)"
          [ -n "$mk" ] || continue
          run claude plugin uninstall "$name@$mk" >/dev/null 2>&1 || true
          run claude plugin marketplace remove "$mk" >/dev/null 2>&1 || true
        done
      fi
      run rm -rf "$(plugins_dir)/claude"
      ;;
    codex)
      for name in $(plugins_of codex); do plugin_is_setting "$name" || codex_remove_plugin "$name"; done
      codex_drop_marketplace
      run rm -rf "$(plugins_dir)/codex"
      ;;
  esac
  plugin_flags_clear_agent "$agent"
  return 0
}

# pack_partial agent: true while other plugins of the agent are still installed after a named uninstall.
pack_partial() {
  [ -n "$PLUGIN_NAMES" ] || return 1
  [ -n "$(find "$(plugins_dir)/$1" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | head -n 1)" ]
}

# mask_check: what the mask plugin can read on this machine. Missing readers only limit scanning; the rules keep masking.
mask_check() {
  local mac=0 pdf=0 ocr=0
  [ "$(os_name)" = "darwin" ] && have swift && mac=1
  if ! have python3; then
    report WARN "$PACK" "mask: python3 not found, Word, Excel, PowerPoint, PDF and pictures are not scanned" "install python3"
    return 0
  fi
  report OK "$PACK" "mask: python3 found"
  if have pdftotext || [ "$mac" = 1 ]; then pdf=1; fi
  if have tesseract || [ "$mac" = 1 ]; then ocr=1; fi
  if [ "$pdf" = 1 ]; then report OK "$PACK" "mask: PDF reader found"; else report OK "$PACK" "mask: no PDF reader, PDFs are not scanned (optional: install poppler for pdftotext)"; fi
  if [ "$ocr" = 1 ]; then report OK "$PACK" "mask: OCR reader found"; else report OK "$PACK" "mask: no OCR reader, pictures are not scanned unless the local model is on (optional: install tesseract)"; fi
  if have ollama; then report OK "$PACK" "mask: Ollama found (optional, name detection)"; else report OK "$PACK" "mask: Ollama not installed (optional, name detection is off)"; fi
}

# codex_check_server name: the MCP server script the plugin points at must exist, and Node must be new enough to run it.
codex_check_server() {
  local script
  script="$(jq -r '.mcpServers | to_entries[0].value.args[0] // empty' "$(plugin_copy codex "$1")/.mcp.json" 2>/dev/null || true)"
  if [ -n "$script" ] && [ ! -f "$script" ]; then
    report WARN "$PACK" "codex: $1 points at $script, which is missing" "devkit install plugins $1 --codex"
  elif have node && [ "$(node_major)" -lt 24 ]; then
    report WARN "$PACK" "codex: $1 needs Node 24 or newer (found $(node --version))" "install Node 24"
  else
    report OK "$PACK" "codex: $1 server script found"
  fi
}
# pack_check_agent agent scope: doctor rows for the installed plugins.
pack_check_agent() {
  local agent="$1" name file mk flag
  if [ "$agent" = "claude" ] && ! have claude; then
    report FAIL "$PACK" "claude CLI not found" "install Claude Code"
    return 0
  fi
  for name in $(plugins_selected "$agent"); do
    flag="$(plugin_flag "$agent" "$name")"
    if plugin_is_setting "$name" && [ -z "$flag" ]; then
      sl_check "$agent"
      continue
    fi
    case "$flag" in
      disabled)
        report OK "$PACK" "$agent: $name is disabled"
        continue
        ;;
      skipped)
        report OK "$PACK" "$agent: $name was skipped (not installed)"
        continue
        ;;
    esac
    case "$agent" in
      opencode)
        file="$(oc_file_for "$name")"
        if [ ! -d "$(plugin_copy opencode "$name")" ]; then
          report WARN "$PACK" "opencode: $name files missing in $(plugins_dir)/opencode" "devkit install plugins --opencode"
        elif jq -e --arg p "file://$(plugin_copy opencode "$name")" '(.plugins // []) | index($p)' "$file" >/dev/null 2>&1; then
          report OK "$PACK" "opencode: $name is listed in $(basename "$file")"
        else
          report WARN "$PACK" "opencode: $name is not listed in $(basename "$file")" "devkit install plugins --opencode"
        fi
        ;;
      claude)
        mk="$(claude_marketplace "$name" 2>/dev/null || true)"
        if claude plugin list 2>/dev/null | grep -q "$name@$mk"; then
          report OK "$PACK" "claude: $name is installed"
          if [ "$name" = "mask" ]; then mask_check; fi
        else
          report WARN "$PACK" "claude: $name is not installed" "devkit install plugins --claude"
        fi
        ;;
      codex)
        if [ ! -d "$(plugin_copy codex "$name")" ]; then
          report WARN "$PACK" "codex: $name files missing in $(plugins_dir)/codex" "devkit install plugins $name --codex"
        elif ! have codex; then
          report WARN "$PACK" "codex: the codex CLI was not found" "install Codex"
        elif codex_plugin_installed "$name"; then
          report OK "$PACK" "codex: $name is installed"
          codex_check_server "$name"
        else
          report WARN "$PACK" "codex: $name is not installed" "devkit install plugins $name --codex"
        fi
        ;;
    esac
  done
}
