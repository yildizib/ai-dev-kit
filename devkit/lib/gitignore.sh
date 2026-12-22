#!/usr/bin/env bash
# Keeps AI tool state out of a project's git history.
# Never edits history and never touches paths that are already ignored or tracked.

GI_START="# >>> devkit (managed) >>>"
GI_END="# <<< devkit (managed) <<<"

is_git_repo() { git -C "$1" rev-parse --git-dir >/dev/null 2>&1; }

# gi_block_entries file: the paths inside the managed block, one per line.
gi_block_entries() {
  [ -f "$1" ] || return 0
  awk -v s="$GI_START" -v e="$GI_END" '$0 == s { on = 1; next } $0 == e { on = 0; next } on' "$1"
}

# gi_strip file: the file without the managed block.
gi_strip() {
  awk -v s="$GI_START" -v e="$GI_END" '$0 == s { skip = 1; next } $0 == e { skip = 0; next } !skip' "$1"
}

# gitignore_apply project path...
gitignore_apply() {
  local project="$1"
  shift
  if ! is_git_repo "$project"; then
    info "$project is not a git repository: .gitignore left alone"
    return 0
  fi
  local path probe add="" file="$project/.gitignore"
  for path in "$@"; do
    if [ -n "$(git -C "$project" ls-files -- "$path" 2>/dev/null | head -n 1)" ]; then
      warn "$path is tracked by git; devkit leaves history alone. To stop tracking it: git rm -r --cached $path"
      continue
    fi
    probe="$path"
    case "$path" in */) probe="${path}x" ;; esac
    if git -C "$project" check-ignore -q -- "$probe" 2>/dev/null; then
      # Ignored already, either by the user or by our own block: nothing to add.
      continue
    fi
    add="$add$path"$'\n'
  done
  [ -n "$add" ] || return 0
  local merged
  merged="$(printf '%s\n%s' "$(gi_block_entries "$file")" "$add" | sed '/^$/d' | sort -u)"
  if is_dry; then
    plan "add to $file: $(printf '%s' "$add" | tr '\n' ' ')"
    return 0
  fi
  local tmp
  tmp="$(mktemp "$project/.gitignore.XXXXXX")"
  {
    if [ -f "$file" ]; then
      gi_strip "$file"
      [ -n "$(tail -c 1 "$file" 2>/dev/null)" ] && printf '\n'
    fi
    printf '%s\n%s\n%s\n' "$GI_START" "$merged" "$GI_END"
  } >"$tmp"
  mv "$tmp" "$file"
  info "ignored in $file: $(printf '%s' "$add" | tr '\n' ' ')"
}

# gitignore_remove project: drops the managed block.
gitignore_remove() {
  local file="$1/.gitignore"
  [ -f "$file" ] && grep -qF "$GI_START" "$file" || return 0
  if is_dry; then
    plan "remove the devkit block from $file"
    return 0
  fi
  local tmp
  tmp="$(mktemp "$1/.gitignore.XXXXXX")"
  gi_strip "$file" >"$tmp"
  mv "$tmp" "$file"
}
