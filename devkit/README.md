# devkit

A shell CLI that installs, configures and checks the tools your AI coding agents rely on, for OpenCode, Claude Code and Codex. Plain bash (3.2+) and `jq`, macOS and Linux.

## What it does

- **Installs** a tool the way it expects (Homebrew, uv or npm) and records where it landed.
- **Configures agents:** writes the MCP entry into OpenCode, Claude Code and Codex config files, globally or for one project.
- **Keeps data in one place:** where a tool allows it, its data goes to `~/.devkit/<tool>` (set through the MCP entry's environment).
- **Keeps AI state out of git:** in a project, adds `.beads/`, `.serena/`, `.rtk/` and friends to `.gitignore` unless they are ignored or tracked already.
- **Checks health** with `doctor`, and removes only what it wrote with `uninstall`.

## Packs

| Pack | What it is | Agent setup |
|---|---|---|
| `basic-memory` | notes that persist across chats | MCP entry, data in `~/.devkit/basic-memory` |
| `serena` | symbol-level code navigation | MCP entry, data in `~/.devkit/serena` |
| `ctx` | Context Mode, keeps big output out of the chat | its own `context-mode setup` |
| `rtk` | condenses terminal output | tool only |
| `beads` | task tracking in the repo | MCP entry (`beads-mcp`), `bd init` per project |

## Use

```bash
devkit install all --opencode --claude --codex --global     # everything, every agent
devkit install ctx rtk                                       # tools only
devkit install beads serena --project . --opencode          # one project
devkit install basic-memory --opencode --global --migrate   # copy ~/.basic-memory into ~/.devkit
devkit doctor --deep
devkit uninstall beads --project . --opencode --keep-tool
devkit list
```

Add `--dry-run` to any command to see the plan without changing anything. Run `devkit help` for every flag.

To put it on your PATH: `ln -s "$(pwd)/devkit/devkit" ~/.local/bin/devkit`.

## Safe by default

- Without an agent flag only the tool is installed.
- Every file devkit changes is backed up first to `~/.devkit/backups`. A second run changes nothing.
- An MCP entry that devkit did not write is never overwritten unless you pass `--force`.
- Existing tool data is never moved silently. devkit keeps using it and tells you how to migrate (a copy, the original stays).
- `uninstall` removes only the entries recorded in `~/.devkit/state.json` and the managed block in `.gitignore`. Data folders are kept.

## Test

```bash
bash devkit/test/run.sh                   # runs in a temporary HOME with fake tools
shellcheck -x devkit/devkit devkit/lib/*.sh devkit/packs/*.sh devkit/test/run.sh
```
