#!/usr/bin/env bash
# Backups of the files devkit changes: list them, restore one, keep the newest few per file.
# A backup is <devkit home>/backups/<stamp>-<name>, with <stamp>-<name>.origin holding the path it was taken from.
set -euo pipefail

BACKUPS_KEEP=10

backups_dir() { printf '%s/backups' "$(devkit_home)"; }

# backup_origin backup: the original path of a backup file, or empty (backups made before 0.2.0 have no record).
backup_origin() {
  if [ -f "$1.origin" ]; then head -n 1 "$1.origin"; fi
}

# backups_all: every backup file, oldest first, one path per line.
backups_all() {
  local dir f
  dir="$(backups_dir)"
  [ -d "$dir" ] || return 0
  for f in "$dir"/*; do
    [ -f "$f" ] || continue
    case "$f" in *.origin) continue ;; esac
    printf '%s\n' "$f"
  done | sort
}

# backups_prune origin: keep the newest $BACKUPS_KEEP backups taken from that path, delete the rest.
backups_prune() {
  local origin="$1" f count=0 total
  total="$(backups_all | while IFS= read -r f; do [ "$(backup_origin "$f")" = "$origin" ] && echo x; done | grep -c x || true)"
  [ "$total" -gt "$BACKUPS_KEEP" ] || return 0
  backups_all | while IFS= read -r f; do
    [ "$(backup_origin "$f")" = "$origin" ] || continue
    count=$((count + 1))
    if [ "$count" -le $((total - BACKUPS_KEEP)) ]; then rm -f "$f" "$f.origin"; fi
  done
}

# backups_resolve ref: the backup a reference names. Accepts a backup file name, a timestamp prefix
# (20261223-101500), or the original path (the newest backup of that file). Dies when it is not exactly one.
backups_resolve() {
  local ref="$1" dir f name hits="" n
  dir="$(backups_dir)"
  if [ -f "$dir/$ref" ] && [ "${ref%.origin}" = "$ref" ]; then
    printf '%s' "$dir/$ref"
    return 0
  fi
  case "$ref" in
    /* | \~/*)
      local want="$ref"
      case "$want" in \~/*) want="$HOME/${want#\~/}" ;; esac
      hits="$(backups_all | while IFS= read -r f; do [ "$(backup_origin "$f")" = "$want" ] && echo "$f"; done || true)"
      [ -n "$hits" ] || die "no backup of $ref (see: devkit backups list)"
      printf '%s' "$hits" | tail -n 1
      return 0
      ;;
  esac
  hits="$(backups_all | while IFS= read -r f; do
    name="$(basename "$f")"
    [ "${name#"$ref"}" != "$name" ] && echo "$f"
  done || true)"
  [ -n "$hits" ] || die "no backup matches $ref (see: devkit backups list)"
  n="$(printf '%s\n' "$hits" | grep -c .)"
  if [ "$n" -gt 1 ]; then
    printf '%s\n' "$hits" | sed 's|.*/||' >&2
    die "$n backups match $ref; give more of the name"
  fi
  printf '%s' "$hits"
}

cmd_backups_list() {
  local f origin size rows=""
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    origin="$(backup_origin "$f")"
    size="$(wc -c <"$f" | tr -d ' ')"
    rows="$rows$(printf '%s\t%s\t%s' "$(basename "$f")" "${origin:-unknown}" "$size")"$'\n'
  done < <(backups_all)
  if [ "${JSON_OUT:-0}" = "1" ]; then
    printf '%s' "$rows" | jq -R -s 'split("\n") | map(select(length > 0) | split("\t") | {backup: .[0], original: .[1], bytes: (.[2] | tonumber)})'
    return 0
  fi
  if [ -z "$rows" ]; then
    echo "no backups yet (devkit makes one before it changes a file)"
    return 0
  fi
  printf '%s' "$rows" | while IFS=$'\t' read -r name origin size; do
    printf '%s  %s bytes  %s\n' "$name" "$size" "$origin"
  done
}

# cmd_restore ref [target]: copy a backup over its original file (or over target). The file it replaces is backed up first.
cmd_restore() {
  local ref="$1" target="${2:-}" backup origin
  backup="$(backups_resolve "$ref")"
  origin="$(backup_origin "$backup")"
  [ -n "$target" ] || target="$origin"
  [ -n "$target" ] || die "$(basename "$backup") has no recorded original path; say where to put it: --to <path>"
  lock_for_change
  info "restore  $(basename "$backup") -> $target"
  if ! is_dry && [ -f "$target" ] && ! confirm "Replace $target with this backup? (the current file is backed up first)"; then
    die "not restored (use --yes to skip the question)"
  fi
  backup_file "$target"
  run mkdir -p "$(dirname "$target")"
  run cp -p "$backup" "$target"
}

# cmd_backups args...: devkit backups [list] [--json] | devkit restore <backup|timestamp|path> [--to path]
# shellcheck disable=SC2034 # DRY_RUN and YES are read by common.sh
cmd_backups() {
  local sub="$1" ref="" target="" arg
  shift
  while [ $# -gt 0 ]; do
    arg="$1"
    case "$arg" in
      --dry-run) DRY_RUN=1 ;;
      --yes | -y) YES=1 ;;
      --json) JSON_OUT=1 ;;
      --to)
        shift
        [ $# -gt 0 ] || die "--to needs a path"
        target="$1"
        ;;
      --to=*) target="${arg#--to=}" ;;
      list) [ "$sub" = "backups" ] || die "unexpected: $arg" ;;
      -*) die "unknown flag: $arg" ;;
      *)
        [ -z "$ref" ] || die "unexpected: $arg"
        ref="$arg"
        ;;
    esac
    shift
  done
  case "$sub" in
    backups)
      [ -z "$ref" ] || die "usage: devkit backups [list] [--json]"
      cmd_backups_list
      ;;
    restore)
      [ -n "$ref" ] || die "usage: devkit restore <backup|timestamp|original path> [--to <path>] (see: devkit backups list)"
      cmd_restore "$ref" "$target"
      ;;
  esac
}
