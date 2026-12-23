#!/usr/bin/env bash
# shellcheck disable=SC2016 # the jq filters use $variables on purpose
# doctor: entries in the agents' own config files that point at a path that no longer exists.
# It reads the agents' files, not only what devkit wrote: a stale entry left by an old checkout is
# exactly what keeps a new install from working. Only absolute paths are checked (/..., ~/..., file://...);
# bare commands such as npx are found through PATH, and anything with $VARS or wildcards is left alone.

PATH_SEP=$'\037'

# path_refs type file: "kind US name US value" for every path or command in the file.
#   type: opencode | claude-mcp | claude-settings | claude-markets | codex
path_refs() {
  local type="$1" file="$2"
  [ -f "$file" ] || return 0
  case "$type" in
    opencode)
      jq -r '
        ( ((.plugins // [])[] | strings | select(startswith("file://")) | sub("^file://"; "")
            | ["plugin", (sub("/$"; "") | split("/") | last), .]),
          ((.mcp // {}) | to_entries[] | select(.value | type == "object")
            | [.key, (.value.command | if type == "array" then .[0] else . end)]
            | select(.[1] | type == "string") | ["mcp", .[0], .[1]]) )
        | join("\u001f")' "$file" 2>/dev/null || true
      ;;
    claude-mcp)
      jq -r '
        (.mcpServers // {}) | to_entries[] | select(.value | type == "object")
        | [.key, .value.command] | select(.[1] | type == "string") | ["mcp", .[0], .[1]] | join("\u001f")' "$file" 2>/dev/null || true
      ;;
    claude-settings)
      jq -r '
        ( ((.statusLine.command? // empty) | strings | ["statusline", "statusLine", .]),
          ((.extraKnownMarketplaces // {}) | to_entries[]
            | select((.value.source.source? // "") | IN("directory", "path", "file"))
            | ["marketplace", .key, (.value.source.path // empty)]) )
        | join("\u001f")' "$file" 2>/dev/null || true
      ;;
    claude-markets)
      jq -r '
        to_entries[] | select((.value.source.source? // "") | IN("directory", "path", "file"))
        | ["marketplace", .key, (.value.source.path // empty)] | join("\u001f")' "$file" 2>/dev/null || true
      ;;
    codex)
      awk -v sep="$PATH_SEP" '
        /^\[/ { name = "" }
        /^\[mcp_servers\.[^].]+\][ \t]*$/ { name = $0; sub(/^\[mcp_servers\./, "", name); sub(/\].*/, "", name) }
        name != "" && /^command[ \t]*=/ { v = $0; sub(/^command[ \t]*=[ \t]*"/, "", v); sub(/".*/, "", v); print "mcp" sep name sep v }' "$file"
      ;;
  esac
}

# path_tokens text: the words of a command line that look like absolute paths (quotes removed).
path_tokens() {
  local word
  for word in $1; do
    word="${word//\"/}"
    word="${word//\'/}"
    case "$word" in /* | \~/*) printf '%s\n' "$word" ;; esac
  done
}

# path_candidates kind value: the paths to check in one reference. A command line may hold several; the rest is one path.
path_candidates() {
  if [ "$1" = "statusline" ]; then path_tokens "$2"; else printf '%s\n' "$2"; fi
}

# path_checkable value: a plain absolute path, nothing that the shell or the agent would expand.
path_checkable() {
  case "$1" in /* | \~/*) ;; *) return 1 ;; esac
  case "$1" in *'$'* | *'*'* | *'`'*) return 1 ;; esac
  return 0
}

path_exists() {
  local p="$1"
  case "$p" in \~/*) p="$HOME/${p#\~/}" ;; esac
  [ -e "$p" ]
}

# managed_pack agent name: the pack whose entry devkit recorded under that name, or empty.
managed_pack() {
  case "$2" in context-mode) printf 'ctx' && return 0 ;; esac # ctx's own setup names its entry after the tool
  [ -f "$(state_file)" ] || return 0
  jq -r --arg a "$1" --arg n "$2" '(.managed // [])[] | select(.agent == $a and .name == $n) | .pack' "$(state_file)" 2>/dev/null | head -n 1
}

# path_hint agent kind name value file scope: the fix doctor suggests ("devkit install ..." runs with --fix).
path_hint() {
  local agent="$1" kind="$2" name="$3" value="$4" file="$5" scope="$6" pack pn p
  case "$kind" in
    plugin)
      pn="${name#opencode-}"
      if plugin_known "$pn"; then
        case "$value" in
          "$(plugins_dir)"/*) printf 'devkit install plugins %s --opencode' "$pn" ;;
          *) printf 'devkit install plugins %s --opencode --migrate' "$pn" ;;
        esac
      else
        printf 'remove the entry file://%s from %s' "$value" "$file"
      fi
      ;;
    marketplace)
      for p in $(plugins_of claude); do
        if [ "$(claude_marketplace "$p" 2>/dev/null)" = "$name" ]; then
          printf 'devkit install plugins %s --claude --migrate' "$p"
          return 0
        fi
      done
      printf 'claude plugin marketplace remove %s' "$name"
      ;;
    statusline)
      case "$value" in
        "$(plugins_dir)"/claude/statusline/*) printf 'devkit install plugins statusline --claude' ;;
        *) printf 'edit statusLine in %s, or remove it' "$file" ;;
      esac
      ;;
    mcp)
      pack="$(managed_pack "$agent" "$name")"
      if [ -n "$pack" ]; then
        printf 'devkit install %s --%s %s' "$pack" "$agent" "$(scope_flags "$scope" "$PROJECT")"
      else
        printf 'fix or remove the server %s in %s' "$name" "$file"
      fi
      ;;
  esac
}

# paths_files agent scope: "type US file" for the agent's config files in that scope.
paths_files() {
  local agent="$1" scope="$2" dir
  case "$agent:$scope" in
    opencode:global)
      dir="$(dirname "$(agent_file opencode global "")")"
      printf 'opencode%s%s/opencode.json\nopencode%s%s/cli.json\n' "$PATH_SEP" "$dir" "$PATH_SEP" "$dir"
      ;;
    opencode:project) printf 'opencode%s%s\n' "$PATH_SEP" "$(agent_file opencode project "$PROJECT")" ;;
    claude:global)
      dir="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
      printf 'claude-mcp%s%s\nclaude-settings%s%s/settings.json\nclaude-markets%s%s/plugins/known_marketplaces.json\n' \
        "$PATH_SEP" "$(agent_file claude global "")" "$PATH_SEP" "$dir" "$PATH_SEP" "$dir"
      ;;
    claude:project) printf 'claude-mcp%s%s\n' "$PATH_SEP" "$(agent_file claude project "$PROJECT")" ;;
    codex:*) printf 'codex%s%s\n' "$PATH_SEP" "$(agent_file codex "$scope" "$PROJECT")" ;;
  esac
}

# doctor_paths: one row per broken path, or one OK row when every path exists.
doctor_paths() {
  local agent scope scopes type file kind name value token seen="" checked=0 broken=0 what
  pack_load plugins # the plugin list is needed for the suggested fixes
  scopes="global"
  [ -z "$PROJECT" ] || scopes="global project"
  for agent in ${AGENTS:-opencode claude codex}; do
    for scope in $scopes; do
      while IFS="$PATH_SEP" read -r type file; do
        [ -n "$type" ] || continue
        while IFS="$PATH_SEP" read -r kind name value; do
          [ -n "$kind" ] || continue
          while IFS= read -r token; do
            path_checkable "$token" || continue
            case "$seen" in *"|$agent|$token|"*) continue ;; esac
            seen="$seen|$agent|$token|"
            checked=$((checked + 1))
            path_exists "$token" && continue
            broken=$((broken + 1))
            case "$kind" in
              plugin) what="plugin entry $name points at" ;;
              mcp) what="MCP server $name starts" ;;
              marketplace) what="marketplace $name is at" ;;
              statusline) what="the statusLine command uses" ;;
            esac
            report WARN "paths" "$agent: $what $token, which does not exist" "$(path_hint "$agent" "$kind" "$name" "$token" "$file" "$scope")"
          done <<<"$(path_candidates "$kind" "$value")"
        done < <(path_refs "$type" "$file")
      done < <(paths_files "$agent" "$scope")
    done
  done
  if [ "$broken" -gt 0 ]; then return 0; fi
  if [ "$checked" -eq 0 ]; then
    report OK "paths" "no absolute paths in the agent configs to check"
  else
    report OK "paths" "all $checked paths in the agent configs exist"
  fi
}
