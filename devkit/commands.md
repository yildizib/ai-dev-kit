# devkit commands

`devkit` installs the tools your AI coding agents use, writes their MCP entries into OpenCode, Claude Code and Codex, and checks that it all works. Needs bash 3.2+ and `jq`.

```
devkit install   <pack>... | all  [flags]
devkit uninstall <pack>... | all  [flags]
devkit enable    plugins <plugin>... | all  [agent flags]
devkit disable   plugins <plugin>... | all  [agent flags]
devkit doctor    [<pack>...]      [flags]
devkit list      [plugins] [--json]
devkit help | --version
```

## Packs

| Pack | What it gives your agent | Scope | Agent setup |
|---|---|---|---|
| `basic-memory` | Notes that persist across chats | global | MCP entry; data in `~/.devkit/basic-memory` |
| `serena` | Symbol-level code navigation and editing | project | MCP entry; data in `~/.devkit/serena` |
| `ctx` | Keeps large command output out of the chat (Context Mode) | global | runs `context-mode setup` for each agent; needs Node 24.15 or newer (`doctor` checks) |
| `rtk` | Condenses terminal output to save tokens | global | tool only, no MCP server |
| `beads` | Task tracking that lives in the repository | project | MCP entry (`beads-mcp`); `bd init` in the project |
| `plugins` | The OpenCode (9), Claude Code (3) and Codex (1) plugins from this repository | global | plugin entries, see below |

Tools are installed the way each expects: Homebrew, `uv` or `npm` (on Linux without Homebrew, `rtk` falls back to cargo or its official installer, after asking).

## plugins

`devkit install plugins --opencode --claude` installs the plugins in `plugins/`:

- **OpenCode:** each plugin is copied to `~/.devkit/plugins/opencode/<name>` (with `npm ci` for those that have dependencies) and listed as a `file://` entry under `plugins` in `opencode.json` (server plugins: ssh-manager, usage-sidebar) or `cli.json` (terminal UI plugins).
- **Claude Code:** each plugin is copied to `~/.devkit/plugins/claude/<name>`, added as a local marketplace and installed with `claude plugin install`. `--lang en|tr` is saved as the plugin's `lang` option.
- Copies live under `~/.devkit`, so moving or deleting the checkout breaks nothing. Run `install` again to update them.
- If OpenCode already lists the same plugin from an older folder (for example a standalone checkout), devkit leaves it alone and warns, because it would load twice. `--migrate` replaces that entry with the devkit copy (backed up first; the old folder itself is untouched).
- **Codex:** the plugin is copied to `~/.devkit/plugins/codex/<name>`, its `.mcp.json` is pointed at the copy, and devkit adds the folder as a local marketplace named `devkit` (`codex plugin marketplace add`) and installs it (`codex plugin add <name>@devkit`). Codex also gets the status line (below).
- Plugins are per user: `--project` is refused.
- `devkit uninstall plugins` removes only the entries under `~/.devkit/plugins` and the copies.

### One plugin at a time

Every command that takes `plugins` also takes plugin names (`plugin` works as a synonym, and a name alone is enough). Run `devkit list plugins` to see them all and their state per agent.

```
devkit install   plugins token-saver --claude         # only this plugin
devkit install   plugins --claude --skip token-saver  # all but this one (also: --skip a,b)
devkit disable   plugins token-saver --claude         # stays installed, stops loading
devkit enable    plugins token-saver --claude
devkit disable   plugins all                          # every plugin, every agent that has it
devkit uninstall plugins ssh-sidebar --opencode       # removes this plugin and its copy only
devkit list      plugins [--opencode] [--claude] [--json]
```

- A name applies to every agent that has the plugin; agent flags narrow it. Naming an agent that does not have the plugin prints a warning and moves on.
- **Disable** keeps the copy and takes the plugin out of the agent: OpenCode loses its `plugins` entry, Claude Code runs `claude plugin disable` (user scope). **Enable** puts it back, and installs it first if it was skipped.
- `devkit` remembers disabled and skipped plugins in `~/.devkit/state.json`. A later `devkit install plugins` still refreshes the files of a disabled plugin but keeps it off, and leaves a skipped plugin out until you name it. `doctor` reports both as fine, and `doctor --fix` does not undo them.
- `enable` and `disable` need plugin names or `all`; `--skip` is for `install` only.

### Task tracker

`task-tracker` (OpenCode, Claude Code, Codex) gives the model `task_create`, `task_update`, `task_list` and `task_label` to keep a plan true: epics with subtasks, status, labels, issue or PR links. All three agents read and write the same file, `.devkit/tasks.json` in the project (found by walking up to the nearest `.git` or `.devkit`; the folder ignores itself in git; an older `.claude/tasks.json` is moved there on first use). Claude Code shows a pane, OpenCode a sidebar section (`tasks-sidebar`), Codex has no pane (use `task_list`). The Codex server needs Node 24 or newer, and `doctor` checks that and the script path.

### Status line

`statusline` is a plugin that is not a folder but one line in the agent's own settings. `devkit install plugins --claude --codex` sets it up with the other plugins; `--skip statusline`, `disable plugins statusline` and `uninstall plugins statusline` work like for any plugin.

| Agent | What devkit writes | What you see |
|---|---|---|
| Claude Code | `statusLine.command` in `~/.claude/settings.json`: runs `claude-statusline.ts` from a copy in `~/.devkit/plugins/claude/statusline` (Node 24 or newer) | `[Opus] ctx 8% \| 5h 24% \| 7d 41% \| main`: model, context, the 5 hour and weekly quota, git branch. The same script keeps the quota for the OpenCode usage sidebar |
| Codex | `[tui] status_line` in `~/.codex/config.toml`, inside a `# >>> devkit:statusline >>>` block | Codex's own items: model, context left, 5 hour limit, weekly limit, git branch. |
| OpenCode | nothing | its footer and the usage sidebar already are the status |

A status line of your own is never overwritten: devkit warns and leaves it. `--force` replaces it, and `uninstall` or `disable` puts yours back (Claude: the old `statusLine` object; Codex: your line was only commented out). `doctor` reports the setting and a missing script path.

### mask

`doctor` shows what the mask plugin can scan on this machine: `python3` (WARN when missing), a PDF reader (`pdftotext`, or `swift` on macOS), an OCR reader (`tesseract`, or `swift` on macOS) and Ollama (these three are optional, never a warning). Missing readers only limit scanning; rule-based masking keeps working.

## install

```
devkit install <pack>... | all [--opencode] [--claude] [--codex] [--global | --project <path>]
               [--dry-run] [--yes] [--force] [--migrate] [--lang en|tr]
```

1. Installs the tool if it is missing and records where it is.
2. For each agent flag, writes the pack's MCP entry (global or project).
3. With `--project`, adds the tool's folders (`.beads/`, `.serena/`, `.rtk/` ...) to `.gitignore` first, unless they are already ignored or tracked, then runs the pack's project setup (`bd init`).

Without an agent flag only the tool is installed. `serena` and `beads` are project-scoped: give `--project <path>` (or `--global`). Running it again changes nothing.

| Flag | Meaning |
|---|---|
| `--opencode` `--claude` `--codex` | agents to configure |
| `--global` | the agent's user-level config (`~/.config/opencode/opencode.json`, `~/.claude.json`, `~/.codex/config.toml`) |
| `--project <path>` | that project's config (`opencode.json`, `.mcp.json`, `.codex/config.toml`); needs a pack name |
| `--dry-run` | print the plan, change nothing |
| `--yes`, `-y` | do not ask (needed for non-interactive runs) |
| `--force` | replace an MCP entry with the same name that devkit did not write |
| `--migrate` | copy existing tool data (for example `~/.basic-memory`) into `~/.devkit`, the original stays; for `plugins`, replace entries that point at an older plugin folder |
| `--lang en\|tr` | language for devkit's plugins, stored in `~/.devkit/config.json` |
| `--latest` | install the newest version of a tool instead of the tested one |
| `--update` | reinstall a tool whose version is not the tested one |

Tool versions: `devkit/versions.json` lists the version each tool had when devkit's tests passed. A new install uses it (`uv tool install basic-memory==X`, `npm install -g context-mode@X`). Homebrew, cargo and the `rtk` installer cannot pin a version, so for those tools the file is only used by `doctor`. `--update` moves an installed tool to the tested version; `--latest` skips the pin.

```bash
devkit install all --opencode --claude --codex --global
devkit install ctx rtk                                   # tools only
devkit install beads serena --project . --opencode
devkit install basic-memory --opencode --global --migrate
```

## uninstall

```
devkit uninstall <pack>... | all [agent flags] [--global | --project <path>] [--keep-tool] [--yes] [--dry-run]
```

Removes only the entries recorded in `~/.devkit/state.json` and the `devkit (managed)` block in `.gitignore`. Your own entries are untouched. Data folders are kept. The tool itself is removed after a question, or never with `--keep-tool`.

## doctor

```
devkit doctor [<pack>...] [agent flags] [--project <path>] [--deep] [--fix] [--json]
```

Reports `OK`, `WARN` or `FAIL` per pack: tool present, installed version against the tested one (`versions.json`), agent entries valid, data folder, and the command that fixes a problem. `--deep` also starts the tools. `--json` prints machine-readable rows. The exit code is non-zero when any check fails.

`--fix` runs the `devkit install ...` commands that doctor suggests (each once, with `--yes`), then checks again. Other suggestions, such as `git rm --cached`, are listed for you to run yourself.

### Missing paths

A `doctor` with no pack name (or `all`) also reads the agents' own files and reports every entry that points at a path that no longer exists, under the pack name `paths`. It looks at all entries, not only the ones devkit wrote, because a leftover from a deleted checkout is what stops a new install from working:

| Agent | What is checked |
|---|---|
| OpenCode | `file://` plugin entries and MCP server commands in `opencode.json` and `cli.json` (`--project`: the project's `opencode.json`) |
| Claude Code | MCP server commands in `~/.claude.json` (`--project`: `.mcp.json`), the script in `statusLine.command` and the folder of every local marketplace, in `settings.json` and `plugins/known_marketplaces.json` |
| Codex | `command` of each `[mcp_servers.*]` in `config.toml` |

Only absolute paths count (`/...`, `~/...`, `file://...`). A bare command such as `npx`, anything with `$VARS` or wildcards, and GitHub marketplaces are left alone. Each row names the file's entry and the fix: a `devkit install ... [--migrate]` command when devkit knows the entry (a plugin from an old folder, a tool it configured; `--fix` runs it), otherwise what to edit by hand. `--opencode`, `--claude` and `--codex` limit the check to those agents.

`devkit install plugins <name> --claude --migrate` also replaces a Claude Code marketplace with the same name that comes from somewhere else (an old folder, GitHub) by the devkit copy. Without `--migrate` devkit only warns.

## self-update

```
devkit self-update [<tag>] [--check] [--dry-run]
```

For a devkit installed with `install.sh`: downloads the newest release (or the tag you name), unpacks it next to the old one under `~/.devkit/ai-dev-kit/<tag>`, and points `current` and the `devkit` link at it. The previous release stays on disk for a rollback (`ln -sfn ~/.devkit/ai-dev-kit/<old tag> ~/.devkit/ai-dev-kit/current`); older ones are deleted. `--check` only says whether a newer release exists. A devkit that runs from a git clone is not touched: use `git pull`.

`install.sh` settings (environment): `DEVKIT_HOME`, `DEVKIT_BIN_DIR` (where the `devkit` link goes, default `~/.local/bin`), `DEVKIT_REPO_URL`. Releases are fetched over HTTPS from GitHub; there is no separate checksum.

## Running twice at once

Commands that write (`install`, `uninstall`, `enable`, `disable`, `restore`, `doctor --fix`) hold a lock folder, `~/.devkit/.lock`, while they run. A second one refuses to start and tells you which process holds it. If that process is gone (a crash), the next run takes the lock over. `--dry-run`, `list`, `backups` and `doctor` without `--fix` never wait for it.

## backups and restore

```
devkit backups [list] [--json]
devkit restore <backup | timestamp | original path> [--to <path>] [--yes] [--dry-run]
```

Before devkit changes a file (an agent's config, a settings file) it copies the old one to `~/.devkit/backups/<timestamp>-<name>` and records where it came from. `devkit backups` lists them. `devkit restore` puts one back: name the backup file, a timestamp prefix (`20261223-1015`), or the original path (the newest backup of that file). It asks first, and backs up the file it replaces, so a restore can be undone. Backups made by older devkit versions have no recorded origin; give `--to <path>` for those. devkit keeps the newest 10 backups per file.

## list

`devkit list` shows each pack with its state (`ok`, `missing`), scope, number of agent entries and description. `--json` for scripts.

## Where things live

`${DEVKIT_HOME:-~/.devkit}`:

| Path | Content |
|---|---|
| `config.json` | language, recorded tool paths, data folders |
| `state.json` | the entries devkit wrote (what `uninstall` may remove) |
| `backups/` | a timestamped copy of every file devkit changed |
| `<tool>/` | data of tools that let you move it (`basic-memory`, `serena`) |

Existing data is never moved silently: devkit keeps using it and prints how to `--migrate`.

## Safety rules

- Every change goes through one wrapper, so `--dry-run` is exact.
- Every file is backed up before it is written; a second run is a no-op.
- An MCP entry devkit did not write is never overwritten without `--force`.
- Tokens, keys and environment values are never printed.

## Testing

```bash
bash devkit/test/run.sh                      # temporary HOME, fake tools
bash devkit/test/docker/docker.sh all        # lint, format, plugin tests, real installs on Linux
bash devkit/test/sandbox.sh                  # the real-install test on this machine, under /private/tmp
```

`docker.sh` modes: `qa`, `e2e`, `existing` (a box with your own settings), `all`, `shell`. Nothing touches your real home.

`PARTS` limits `qa` to what a change touched: `PARTS="devkit opencode/ssh-sidebar" bash devkit/test/docker/docker.sh qa`. `bash scripts/ci-parts.sh <base>` prints the parts for a change (`devkit`, `repo`, `opencode/<plugin>`, `claude/<plugin>`).

### CI

`.github/workflows/ci.yml` runs the same scripts:

| When | What |
|---|---|
| Pull request to `develop` or `main` | Linux `qa` for the parts the change touches (`ci-parts.sh`). A docs-only change runs the repository checks only. |
| Push to `main` (a release) or a manual run | Everything on Linux: `qa`, `e2e` and `existing`. |

The job `ci ok` is the one to require in branch protection: it passes when every job passed or was skipped on purpose. A plugin with no checks in `qa.sh` fails the run, so none goes untested.

There is no macOS job: GitHub has few macOS arm64 runners and the job often waited 15 minutes for one and was cancelled. Before a release, run the macOS checks by hand: `bash devkit/test/sandbox.sh` and `PATH="/bin:$PATH" /bin/bash devkit/test/run.sh` (macOS ships bash 3.2).
