#!/usr/bin/env bash
# RTK: condenses terminal output to save tokens. A command-line tool, no MCP server.
RTK_INSTALLER_URL="https://raw.githubusercontent.com/rtk-ai/rtk/master/install.sh"
pack_describe() { echo "Condenses terminal output to save tokens (RTK)"; }
pack_tools() { echo rtk; }
# Homebrew first, then cargo, then the project's own installer (only after you confirm: it runs a downloaded script).
# None of these routes can pin a version, so rtk is only checked by doctor against versions.json.
pack_install_tool() {
  if have brew; then
    run brew install rtk
  elif have cargo; then
    run cargo install --git https://github.com/rtk-ai/rtk --branch master rtk
  elif have curl && confirm "Run the official rtk installer from $RTK_INSTALLER_URL?"; then
    run sh -c "curl -fsSL '$RTK_INSTALLER_URL' | sh"
  else
    die "cannot install rtk automatically. Install it yourself (curl -fsSL $RTK_INSTALLER_URL | sh), then run devkit again, or pass --yes to let devkit run that installer."
  fi
}
pack_uninstall_tool() {
  if have brew && brew list --formula rtk >/dev/null 2>&1; then
    run brew uninstall rtk
  elif have cargo; then
    run cargo uninstall rtk
  else info "rtk: remove the rtk binary yourself ($(locate rtk))"; fi
}
pack_project_paths() { echo ".rtk/"; }
pack_hint() { echo "Teach your agent to use it: rtk init -g   (see rtk init --help)"; }
