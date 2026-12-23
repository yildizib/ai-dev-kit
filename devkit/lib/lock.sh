#!/usr/bin/env bash
# One devkit run at a time may change state: a `mkdir` lock in the devkit home (mkdir is atomic on every platform).
set -euo pipefail

LOCK_HELD=0

lock_dir() { printf '%s/.lock' "$(devkit_home)"; }

# lock_acquire: take the lock, or die naming the run that holds it. A lock left by a run that no longer exists is removed.
lock_acquire() {
  local dir pid
  dir="$(lock_dir)"
  mkdir -p "$(devkit_home)"
  # a devkit run started by a run that holds the lock (doctor --fix) works under that lock
  if [ -n "${DEVKIT_LOCK_OWNER:-}" ] && [ "$(cat "$dir/pid" 2>/dev/null || true)" = "$DEVKIT_LOCK_OWNER" ]; then return 0; fi
  if ! mkdir "$dir" 2>/dev/null; then
    pid="$(cat "$dir/pid" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      die "another devkit run is changing things right now (pid $pid); wait for it to finish"
    fi
    # the holder is gone (crash, kill): take the lock over
    rm -rf "$dir"
    mkdir "$dir" 2>/dev/null || die "another devkit run started at the same moment; try again"
  fi
  printf '%s\n' "$$" >"$dir/pid"
  LOCK_HELD=1
  export DEVKIT_LOCK_OWNER="$$"
  trap lock_release EXIT
}

lock_release() {
  if [ "$LOCK_HELD" = "1" ]; then
    rm -rf "$(lock_dir)"
    LOCK_HELD=0
  fi
}

# lock_for_change: lock unless nothing will be written (--dry-run).
lock_for_change() {
  if is_dry; then return 0; fi
  lock_acquire
}
