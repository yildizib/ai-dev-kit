# ai-dev-kit

**Everything a solo developer needs to build products with AI agents, set up in one command.**

Building alone with an AI coding agent means assembling a toolbox: memory that survives between chats, code navigation that understands symbols, task tracking, token savings, and the plugins that make it all pleasant to use. Each piece installs differently and wires into each agent differently. ai-dev-kit does that work for you, and keeps it healthy afterwards.

It has two parts:

- **`devkit`**: a plain-shell CLI that installs, configures and checks the tools (basic-memory, serena, ctx, rtk, beads) for OpenCode, Claude Code and Codex.
- **`plugins/`**: ready-made agent plugins, one folder per agent (`opencode/`, `claude/`, `codex/`).

## Why

- **Start fast.** One command takes a fresh machine or a new project to a working agent setup.
- **Stay consistent.** The same toolbox across every agent and every repo, without copy-pasting config.
- **Stay safe.** Every write is idempotent and backed up. Uninstall removes only what devkit created. `--dry-run` shows the plan first.
- **Know it works.** `devkit doctor` tells you what is broken and which command fixes it.

## devkit

```
devkit install   <pack>... | all   [--opencode] [--claude] [--codex] [--global | --project <path>] [--dry-run]
devkit uninstall <pack>... | all   [same flags]
devkit doctor    [<pack>...]       [--deep] [--json]
devkit list
```

```
devkit install all --opencode --claude --codex      # the whole toolbox, every agent
devkit install beads serena --project . --opencode  # per-project tools
devkit doctor --deep                                # health check
```

Without an agent flag, only the tool is installed. In project scope, `.gitignore` is checked first: needed paths are added, and paths that are already ignored are left alone.

## Packs

| Pack | What it gives your agent |
|---|---|
| `basic-memory` | Notes that persist across chats |
| `serena` | Symbol-level code navigation and editing |
| `ctx` | Keeps large command output out of the conversation |
| `rtk` | Condenses terminal output to save tokens |
| `beads` | Task tracking that lives in the repository |

## Plugins

| Folder | Contents |
|---|---|
| `plugins/opencode/` | ssh-manager, ssh-sidebar, usage-sidebar, agents-sidebar, worktree-sidebar, beads-sidebar, project-memory |
| `plugins/claude/` | mask, task-tracker, token-saver |
| `plugins/codex/` | empty for now |

## Status

In development. `devkit` works for the five packs (see [devkit/README.md](devkit/README.md)); plugins are copied but not yet installed by devkit. Supports macOS and Linux. Details: [docs/devkit-plan-product.md](docs/devkit-plan-product.md). Landing page: https://ibrahimyildiz.dev/ai-dev-kit/
