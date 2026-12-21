# ai-dev-kit

A personal development kit for AI coding agents (OpenCode, Claude Code, Codex). It has two parts:

- **`devkit`**: a shell CLI that installs, configures and checks the tools agents rely on (basic-memory, serena, ctx, rtk, beads).
- **`plugins/`**: agent-specific plugins (`opencode/`, `claude/`, `codex/`).

## devkit

```
devkit install   <pack>... | all   [--opencode] [--claude] [--codex] [--global | --project <path>] [--dry-run]
devkit uninstall <pack>... | all   [same flags]
devkit doctor    [<pack>...]       [--deep] [--json]
devkit list
```

Examples:

```
devkit install all --opencode --claude --codex
devkit install beads serena --project . --opencode
devkit doctor --deep
```

Without an agent flag, only the tool is installed. `--dry-run` shows what would happen without writing anything. In project scope, `.gitignore` is checked first: required paths are added, and paths that are already ignored are left alone.

Packs: `basic-memory`, `serena`, `ctx`, `rtk`, `beads`.

## plugins

| Folder | Contents |
|---|---|
| `plugins/opencode/` | ssh-manager, ssh-sidebar, usage-sidebar, agents-sidebar, worktree-sidebar, beads-sidebar, project-memory |
| `plugins/claude/` | mask, task-tracker, token-saver |
| `plugins/codex/` | empty for now |

## Status

In design. Details: [docs/devkit-plan-product.md](docs/devkit-plan-product.md). Platform: macOS.
