#!/usr/bin/env bash
# devkit self-update: install a newer release with the install.sh that ships with this one.
set -euo pipefail

# cmd_self_update [<tag>] [--check]
# shellcheck disable=SC2034 # DRY_RUN is read by common.sh
cmd_self_update() {
  local installer="$DEVKIT_ROOT/../install.sh" arg check=0 tag=""
  for arg in "$@"; do
    case "$arg" in
      --check) check=1 ;;
      --dry-run) DRY_RUN=1 ;;
      -*) die "unknown flag: $arg" ;;
      *) tag="$arg" ;;
    esac
  done
  [ -f "$installer" ] || die "install.sh not found next to devkit; reinstall with the install script from the README"
  if [ -e "$DEVKIT_ROOT/../.git" ]; then
    die "this devkit runs from a git checkout ($(cd "$DEVKIT_ROOT/.." && pwd)); update it with git pull"
  fi
  if [ "$check" = "1" ]; then
    bash "$installer" --check ${tag:+"$tag"}
    return 0
  fi
  if is_dry; then
    plan "bash $installer ${tag:-<newest release>}"
    return 0
  fi
  lock_for_change
  # the installer replaces the folder this script runs from, so it is the last thing that runs
  bash "$installer" ${tag:+"$tag"}
}
