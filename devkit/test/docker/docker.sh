#!/usr/bin/env bash
# Builds the Linux test image and runs checks inside it. Nothing touches your real HOME or agent configs.
#   docker.sh qa    lint, format, types and unit tests for devkit and every plugin
#                   (PARTS="devkit opencode/ssh-manager" limits it to what a change touched)
#   docker.sh e2e   real installs of every pack, OpenCode v2 and Claude Code read the result
#   docker.sh all   both (default)
#   docker.sh shell an interactive shell in the box
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
IMAGE="${DEVKIT_IMAGE:-devkit-linux}"

command -v docker >/dev/null 2>&1 || {
  echo "docker is required" >&2
  exit 1
}
docker build -q -t "$IMAGE" "$HERE" >/dev/null
mode="${1:-all}"
run() {
  local envs=()
  [ -z "${PARTS:-}" ] || envs=(-e "PARTS=$PARTS")
  docker run --rm ${envs[@]+"${envs[@]}"} -v "$REPO:/src:ro" "$IMAGE" "$@"
}
rc=0
case "$mode" in
  qa) run bash /src/devkit/test/docker/qa.sh || rc=$? ;;
  e2e) run bash /src/devkit/test/docker/e2e.sh || rc=$? ;;
  existing) run bash /src/devkit/test/docker/existing.sh || rc=$? ;;
  all)
    run bash /src/devkit/test/docker/qa.sh || rc=$?
    run bash /src/devkit/test/docker/e2e.sh || rc=$?
    run bash /src/devkit/test/docker/existing.sh || rc=$?
    ;;
  shell) docker run --rm -it -v "$REPO:/src:ro" "$IMAGE" bash ;;
  *)
    echo "usage: docker.sh qa|e2e|existing|all|shell" >&2
    exit 2
    ;;
esac
exit "$rc"
