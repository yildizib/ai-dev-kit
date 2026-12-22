#!/usr/bin/env bash
# shellcheck disable=SC2016 # the jq filters use $variables on purpose
# Writes MCP server entries into the agents' own config files.
#   opencode  opencode.json            .mcp[name]         {type:"local", command:[...], environment}
#   claude    ~/.claude.json | .mcp.json  .mcpServers[name]  {type:"stdio", command, args, env}
#   codex     config.toml              [mcp_servers.name]  inside a "# >>> devkit:name >>>" block
# A spec is JSON: {"command": "...", "args": [...], "env": {...}}.

agent_valid() {
  case "$1" in opencode | claude | codex) return 0 ;; *) return 1 ;; esac
}

# agent_file agent scope project
agent_file() {
  local agent="$1" scope="$2" project="$3"
  case "$agent:$scope" in
    opencode:global) printf '%s/opencode/opencode.json' "${XDG_CONFIG_HOME:-$HOME/.config}" ;;
    opencode:project) printf '%s/opencode.json' "$project" ;;
    claude:global) printf '%s/.claude.json' "$HOME" ;;
    claude:project) printf '%s/.mcp.json' "$project" ;;
    codex:global) printf '%s/.codex/config.toml' "$HOME" ;;
    codex:project) printf '%s/.codex/config.toml' "$project" ;;
  esac
}

json_valid() { [ ! -f "$1" ] || jq -e . "$1" >/dev/null 2>&1; }

# agent_has_entry agent file name
agent_has_entry() {
  local agent="$1" file="$2" name="$3"
  [ -f "$file" ] || return 1
  case "$agent" in
    opencode) jq -e --arg n "$name" '.mcp[$n]' "$file" >/dev/null 2>&1 ;;
    claude) jq -e --arg n "$name" '.mcpServers[$n]' "$file" >/dev/null 2>&1 ;;
    codex) grep -q "^\[mcp_servers\.$name\]" "$file" ;;
  esac
}

# toml_block name spec: the managed TOML block for one server.
toml_block() {
  local name="$1" spec="$2"
  printf '# >>> devkit:%s >>>\n' "$name"
  jq -r --arg n "$name" '
    "[mcp_servers.\($n)]\ncommand = \(.command|@json)\nargs = \(.args|@json)\nstartup_timeout_sec = 90"
    + (if ((.env // {})|length) > 0
       then "\n[mcp_servers.\($n).env]\n" + (.env|to_entries|map("\(.key) = \(.value|@json)")|join("\n"))
       else "" end)' <<<"$spec"
  printf '# <<< devkit:%s <<<\n' "$name"
}

# toml_strip file name: the file without devkit's block for that server (stdout).
toml_strip() {
  awk -v s="# >>> devkit:$2 >>>" -v e="# <<< devkit:$2 <<<" '
    $0 == s { skip = 1; next }
    $0 == e { skip = 0; next }
    !skip' "$1"
}

# agent_set_mcp agent file name spec
agent_set_mcp() {
  local agent="$1" file="$2" name="$3" spec="$4"
  case "$agent" in
    opencode)
      json_update "$file" '(.["$schema"] //= "https://opencode.ai/config.json")
        | .mcp[$n] = ({type:"local", command:([$s.command] + $s.args), enabled:true, timeout:60000}
          + (if (($s.env // {})|length) > 0 then {environment:$s.env} else {} end))' \
        --arg n "$name" --argjson s "$spec"
      ;;
    claude)
      json_update "$file" '.mcpServers[$n] = ({type:"stdio", command:$s.command, args:$s.args}
          + (if (($s.env // {})|length) > 0 then {env:$s.env} else {} end))' \
        --arg n "$name" --argjson s "$spec"
      ;;
    codex)
      if is_dry; then
        plan "write [mcp_servers.$name] block to $file"
        return 0
      fi
      mkdir -p "$(dirname "$file")"
      local tmp
      tmp="$(mktemp "${file}.XXXXXX")"
      {
        [ -f "$file" ] && toml_strip "$file" "$name"
        toml_block "$name" "$spec"
      } >"$tmp"
      if [ -f "$file" ] && cmp -s "$file" "$tmp"; then
        rm -f "$tmp"
        return 0
      fi
      backup_file "$file"
      mv "$tmp" "$file"
      ;;
  esac
}

# agent_unset_mcp agent file name
agent_unset_mcp() {
  local agent="$1" file="$2" name="$3"
  [ -f "$file" ] || return 0
  case "$agent" in
    opencode) json_update "$file" 'del(.mcp[$n])' --arg n "$name" ;;
    claude) json_update "$file" 'del(.mcpServers[$n])' --arg n "$name" ;;
    codex)
      if is_dry; then
        plan "remove [mcp_servers.$name] block from $file"
        return 0
      fi
      local tmp
      tmp="$(mktemp "${file}.XXXXXX")"
      toml_strip "$file" "$name" >"$tmp"
      backup_file "$file"
      mv "$tmp" "$file"
      ;;
  esac
}
