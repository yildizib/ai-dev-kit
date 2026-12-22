#!/usr/bin/env bash
# Runs a command (default: docker/e2e.sh) on this machine in a throwaway sandbox under /private/tmp.
# HOME, XDG_*, npm and uv folders all point into the sandbox, and PATH holds only a few symlinked
# system tools (no Homebrew), so nothing in your real configuration or tool folders can change.
#   sandbox.sh                 real-install e2e
#   sandbox.sh bash           an interactive shell inside the sandbox
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SB="$(mktemp -d /private/tmp/devkit-sandbox.XXXXXX)"
mkdir -p "$SB/home" "$SB/bin" "$SB/npm"
for t in bash sh env jq git curl node npm npx uv uvx opencode claude perl python3 tar gzip sed awk grep cat ls mkdir rm cp mv chmod ln dirname basename head tail tr sort uniq wc date sleep kill ps mktemp readlink stat find xargs tee id uname cut diff cmp shasum sha256sum timeout gtimeout tmux; do
  p="$(command -v "$t" 2>/dev/null || true)"
  [ -n "$p" ] && ln -sf "$p" "$SB/bin/$t"
done
trap 'echo "sandbox kept at $SB (rm -rf it when done)"' EXIT
export HOME="$SB/home" XDG_CONFIG_HOME="$SB/home/.config" XDG_DATA_HOME="$SB/home/.local/share" XDG_CACHE_HOME="$SB/home/.cache"
export NPM_CONFIG_PREFIX="$SB/npm" NPM_CONFIG_CACHE="$SB/home/.npm"
export UV_TOOL_DIR="$SB/home/.local/share/uv/tools" UV_TOOL_BIN_DIR="$SB/home/.local/bin" UV_CACHE_DIR="$SB/home/.cache/uv"
export PATH="$SB/home/.local/bin:$SB/npm/bin:$SB/bin:/usr/bin:/bin"
export DEVKIT_ISOLATED=1
unset DEVKIT_HOME BASIC_MEMORY_CONFIG_DIR SERENA_HOME
cd "$HOME"
# OpenCode v2 runs a managed service on a fixed port; give the sandbox its own so it never meets the real one.
opencode service set port "$((40000 + RANDOM % 10000))" >/dev/null 2>&1 || true
if [ "$#" -eq 0 ]; then SRC="$REPO" bash "$HERE/docker/e2e.sh"; else "$@"; fi
