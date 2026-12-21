#!/usr/bin/env bash
# RTK: condenses terminal output to save tokens. A command-line tool, no MCP server.
pack_describe() { echo "Condenses terminal output to save tokens (RTK)"; }
pack_tools() { echo rtk; }
pack_install_tool() {
  have brew || die "Homebrew is required to install rtk: https://brew.sh"
  run brew install rtk
}
pack_uninstall_tool() { run brew uninstall rtk; }
pack_project_paths() { echo ".rtk/"; }
pack_hint() { echo "Teach your agent to use it: rtk init -g   (see rtk init --help)"; }
