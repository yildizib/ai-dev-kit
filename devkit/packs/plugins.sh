#!/usr/bin/env bash
# shellcheck disable=SC2016 # the jq filters use $variables on purpose
# Plugins: the OpenCode and Claude Code plugins from this repository.
# Each plugin is copied to <devkit home>/plugins/<agent>/<name>, so moving or deleting the checkout breaks nothing.
#   OpenCode: a file:// entry in opencode.json (server plugins) or cli.json (terminal UI plugins), key "plugins".
#   Claude Code: a local marketplace plus `claude plugin install`; the language is set as a plugin option.
OC_SERVER_PLUGINS="ssh-manager usage-sidebar"
OC_TUI_PLUGINS="agents-sidebar beads-sidebar project-memory ssh-sidebar worktree-sidebar"
CLAUDE_PLUGINS="mask task-tracker token-saver"

pack_describe() { echo "Ready-made plugins for OpenCode and Claude Code"; }
pack_default_scope() { echo global; }
pack_hint() { echo "restart OpenCode and Claude Code to load the plugins"; }

plugins_src() { (cd "$DEVKIT_ROOT/../plugins" 2>/dev/null && pwd -P); }
plugins_dir() { printf '%s/plugins' "$(devkit_home)"; }
oc_config_dir() { dirname "$(agent_file opencode global "")"; }

# oc_file_for name: the OpenCode file that lists the plugin.
oc_file_for() {
  case " $OC_SERVER_PLUGINS " in
    *" $1 "*) printf '%s/opencode.json' "$(oc_config_dir)" ;;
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

oc_add_plugin() {
  local name="$1" file dst src old o
  file="$(oc_file_for "$name")"
  dst="$(plugins_dir)/opencode/$name"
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
  json_update "$file" '(.["$schema"] //= $s) | .plugins = ((.plugins // []) | if index($p) then . else . + [$p] end)' \
    --arg s "$(oc_schema_for "$file")" --arg p "file://$dst"
  if is_dry; then plan "$PACK  opencode: would add $name to $file"; else ok "$PACK  opencode: $name -> $(basename "$file")"; fi
}

claude_marketplace() { jq -r .name "$(plugins_src)/claude/$1/.claude-plugin/marketplace.json"; }

claude_add_plugin() {
  local name="$1" mk dst src
  src="$(plugins_src)/claude/$name"
  dst="$(plugins_dir)/claude/$name"
  [ -d "$src" ] || {
    warn "$PACK  $name not found in $src"
    return 0
  }
  mk="$(claude_marketplace "$name")"
  run copy_plugin "$src" "$dst"
  if ! claude plugin marketplace list 2>/dev/null | grep -q "$mk"; then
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
  if is_dry; then plan "$PACK  claude: would install $name"; else ok "$PACK  claude: $name ($mk)"; fi
}

pack_configure_agent() {
  local agent="$1" scope="$2" name
  if [ "$scope" = "project" ]; then
    warn "$PACK  plugins are installed for your user, not per project; use --global"
    return 3
  fi
  case "$agent" in
    opencode)
      for name in $OC_SERVER_PLUGINS $OC_TUI_PLUGINS; do oc_add_plugin "$name"; done
      ;;
    claude)
      have claude || {
        warn "$PACK  the claude CLI was not found; install Claude Code first"
        return 3
      }
      for name in $CLAUDE_PLUGINS; do claude_add_plugin "$name"; done
      ;;
    codex)
      info "$PACK  there are no Codex plugins yet"
      return 3
      ;;
  esac
  return 0
}

pack_unconfigure_agent() {
  local agent="$1" f name mk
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
        for name in $CLAUDE_PLUGINS; do
          mk="$(claude_marketplace "$name" 2>/dev/null || true)"
          [ -n "$mk" ] || continue
          run claude plugin uninstall "$name@$mk" >/dev/null 2>&1 || true
          run claude plugin marketplace remove "$mk" >/dev/null 2>&1 || true
        done
      fi
      run rm -rf "$(plugins_dir)/claude"
      ;;
  esac
  return 0
}

# pack_check_agent agent scope: doctor rows for the installed plugins.
pack_check_agent() {
  local agent="$1" name file mk
  case "$agent" in
    opencode)
      for name in $OC_SERVER_PLUGINS $OC_TUI_PLUGINS; do
        file="$(oc_file_for "$name")"
        if [ ! -d "$(plugins_dir)/opencode/$name" ]; then
          report WARN "$PACK" "opencode: $name files missing in $(plugins_dir)/opencode" "devkit install plugins --opencode"
        elif jq -e --arg p "file://$(plugins_dir)/opencode/$name" '(.plugins // []) | index($p)' "$file" >/dev/null 2>&1; then
          report OK "$PACK" "opencode: $name is listed in $(basename "$file")"
        else
          report WARN "$PACK" "opencode: $name is not listed in $(basename "$file")" "devkit install plugins --opencode"
        fi
      done
      ;;
    claude)
      have claude || {
        report FAIL "$PACK" "claude CLI not found" "install Claude Code"
        return 0
      }
      for name in $CLAUDE_PLUGINS; do
        mk="$(claude_marketplace "$name" 2>/dev/null || true)"
        if claude plugin list 2>/dev/null | grep -q "$name@$mk"; then
          report OK "$PACK" "claude: $name is installed"
        else
          report WARN "$PACK" "claude: $name is not installed" "devkit install plugins --claude"
        fi
      done
      ;;
  esac
}
