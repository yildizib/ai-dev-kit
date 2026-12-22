#!/usr/bin/env bash
# shellcheck disable=SC2016 # the jq filters use $variables on purpose
# devkit's own files under $DEVKIT_HOME (default ~/.devkit):
#   config.json  language, recorded tool paths and data directories (read by the plugins)
#   state.json   what devkit wrote into agent configs, so uninstall removes only that
#   <pack>/      per-tool data directories (for example basic-memory/)

config_file() { printf '%s/config.json' "$(devkit_home)"; }
state_file() { printf '%s/state.json' "$(devkit_home)"; }

# ensure_home: creates the devkit home with private permissions.
ensure_home() {
  local home
  home="$(devkit_home)"
  if is_dry; then
    [ -d "$home" ] || plan "mkdir -p $home"
    return 0
  fi
  mkdir -p "$home"
  chmod 700 "$home"
  [ -f "$(config_file)" ] || printf '{}\n' >"$(config_file)"
  [ -f "$(state_file)" ] || printf '{"managed":[]}\n' >"$(state_file)"
}

# json_update file jq-filter [jq args...]: atomic in-place edit with a backup of the old file.
json_update() {
  local file="$1" filter="$2"
  shift 2
  if is_dry; then
    plan "update $file ($filter)"
    return 0
  fi
  local tmp
  mkdir -p "$(dirname "$file")"
  tmp="$(mktemp "${file}.XXXXXX")"
  if [ -f "$file" ]; then
    jq "$@" "$filter" "$file" >"$tmp" || {
      rm -f "$tmp"
      die "cannot edit $file (is it valid JSON?)"
    }
  else
    jq -n "$@" "$filter" >"$tmp" || {
      rm -f "$tmp"
      die "cannot create $file"
    }
  fi
  if [ -f "$file" ] && cmp -s "$file" "$tmp"; then
    rm -f "$tmp" # nothing changed: keep the file (and its mtime) as it is
    return 0
  fi
  [ -f "$file" ] && backup_file "$file"
  mv "$tmp" "$file"
}

cfg_get() { # cfg_get '.lang'
  [ -f "$(config_file)" ] || return 0
  jq -r "$1 // empty" "$(config_file)" 2>/dev/null || true
}

cfg_set_lang() { json_update "$(config_file)" '.lang = $v' --arg v "$1"; }
cfg_set_tool() { json_update "$(config_file)" '.tools[$n] = $p' --arg n "$1" --arg p "$2"; }
cfg_set_data() { json_update "$(config_file)" '.data[$n] = $p' --arg n "$1" --arg p "$2"; }
cfg_unset_pack() { json_update "$(config_file)" 'del(.tools[$n]) | del(.data[$n])' --arg n "$1"; }

# ---- managed entries -----------------------------------------------------
# One record per agent config entry devkit wrote: {pack, agent, scope, project, file, name}
state_add() { # pack agent scope project file name
  json_update "$(state_file)" \
    '.managed = ((.managed // []) | map(select((.pack==$p and .agent==$a and .scope==$s and .project==$j and .name==$n) | not))) + [{pack:$p,agent:$a,scope:$s,project:$j,file:$f,name:$n}]' \
    --arg p "$1" --arg a "$2" --arg s "$3" --arg j "$4" --arg f "$5" --arg n "$6"
}

state_remove() { # pack agent scope project name
  json_update "$(state_file)" \
    '.managed = ((.managed // []) | map(select((.pack==$p and .agent==$a and .scope==$s and .project==$j and .name==$n) | not)))' \
    --arg p "$1" --arg a "$2" --arg s "$3" --arg j "$4" --arg n "$5"
}

# state_entries pack: agent scope project file name joined by \037 (a non-blank separator, so empty fields survive `read`).
state_entries() {
  [ -f "$(state_file)" ] || return 0
  jq -r --arg p "$1" '(.managed // [])[] | select(.pack==$p) | [.agent,.scope,.project,.file,.name] | join("\u001f")' "$(state_file)"
}

state_has() { # pack agent scope project name
  [ -f "$(state_file)" ] || return 1
  jq -e --arg p "$1" --arg a "$2" --arg s "$3" --arg j "$4" --arg n "$5" \
    '(.managed // []) | any(.pack==$p and .agent==$a and .scope==$s and .project==$j and .name==$n)' \
    "$(state_file)" >/dev/null 2>&1
}
