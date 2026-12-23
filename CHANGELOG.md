# Changelog

## 0.2.1 (2026-12-23)

### repository
- CI: the macOS jobs are gone. GitHub has few macOS arm64 runners and the jobs often waited 15 minutes for one and were cancelled (four runs, no result). macOS is checked by hand before a release with `devkit/test/sandbox.sh` and the unit tests on `/bin/bash` 3.2.

## 0.2.0 (2026-12-23)

### repository
- CI (`.github/workflows/ci.yml`): pull requests run only the parts a change touches (`scripts/ci-parts.sh`: devkit, repository checks, or the affected plugin) on Linux; `main` runs everything on Linux and macOS (unit tests under bash 3.2, real install in a sandbox). `docker.sh qa` takes `PARTS`, and a plugin with no checks in `qa.sh` fails the run.

### devkit
- Tested tool versions: `devkit/versions.json` pins `basic-memory`, `serena`, `context-mode`, `bd`, `beads-mcp` and `rtk`. New installs use them; `--latest` installs the newest; `--update` moves an installed tool to the tested version. `doctor` warns when a tool differs from the tested version.
- Plugins one at a time: `install`, `uninstall`, `doctor` and `list` accept plugin names, `install plugins --skip a,b` leaves some out, and the new `devkit enable|disable plugins <name>... | all` turns a plugin off and on without uninstalling it. Disabled and skipped plugins are remembered, so a later install or `doctor --fix` does not bring them back. `devkit list plugins` shows every plugin per agent.
- Task tracker for all agents: `task-tracker` now exists for OpenCode (tools), Claude Code (existing pane) and Codex (an MCP server plus a skill, installed through a local `devkit` marketplace), and `tasks-sidebar` shows the list in OpenCode. They share one task core (`plugins/shared/task-core`, checked by `scripts/check-shared.mjs`) and one file, `.devkit/tasks.json` (self-ignoring folder); `.claude/tasks.json` is moved there on first use. `doctor` checks the Codex plugin, its server script and Node 24.
- mask: keeps masking with rules when Ollama, python3 or the PDF/OCR tools are missing. PDFs are read by `pdftotext` or macOS PDFKit, pictures by `tesseract` or macOS Vision (new `tools/ocr.swift`), and the local model only when no OCR reader exists. One "limited mode" notice per session says what cannot be scanned, and each unscanned file gets a notice with the reason. `devkit doctor` reports python3 (a warning when missing), the PDF reader, the OCR reader and Ollama (optional).\n- Status line: `devkit install plugins` also sets up a status line (plugin name `statusline`). Claude Code gets `statusLine.command` pointing at `claude-statusline.ts` (a copy under `~/.devkit/plugins/claude/statusline`), which now prints `[Opus] ctx 8% | 5h 24% | 7d 41% | main` and keeps saving the quota for the OpenCode sidebar; Codex gets `[tui] status_line` with its built-in items (model, context, 5 hour and weekly limit, git branch). A status line you set yourself is left alone unless `--force`, and `uninstall`/`disable` put it back. `doctor` checks it. OpenCode needs nothing.
- `install.sh` installs the newest release (`curl ... | bash`) into `~/.devkit/ai-dev-kit` and links `devkit` into `~/.local/bin`; `devkit self-update [<tag>] [--check]` updates it and keeps the previous release for a rollback. A devkit that runs from a git clone refuses to self-update.
- Two devkit runs never write at the same time: `install`, `uninstall`, `enable`, `disable`, `restore` and `doctor --fix` take a lock (`~/.devkit/.lock`); a second run stops and names the first. A lock left by a crashed run is taken over. `--dry-run`, `list` and plain `doctor` do not need it.
- `devkit backups` lists the backups devkit made before changing a file, and `devkit restore <backup|timestamp|path> [--to path]` puts one back (the replaced file is backed up first). Backups now record their original path, and only the newest 10 per file are kept.\n- `doctor` finds broken paths: a full `devkit doctor` also reads the OpenCode, Claude Code and Codex files and reports every plugin, MCP server, statusLine script and local marketplace that points at a path that no longer exists, with the `devkit install ... --migrate` fix where devkit knows the entry. `devkit install plugins <name> --claude --migrate` now replaces a Claude Code marketplace that comes from another place (an old folder or GitHub) with the devkit copy; without `--migrate` devkit warns.
- Fixes found by the first CI run on macOS: `uv` tools (`basic-memory`, `beads-mcp`, `serena`) now all install with Python 3.13, because uv took the newest Python (3.15) and `onnxruntime` has no wheels for it yet; `bd` is installed through npm with `--allow-scripts=@beads/bd`, because newer npm skips the install script that downloads the binary; and after installing a tool devkit checks that it starts, instead of reporting success for a tool that cannot run.
- `ctx` checks the Node version first: `context-mode` needs Node 24.15 or newer, so with an older Node devkit still installs the package, skips the agent setup with one clear message instead of a failed setup, and `doctor` reports the Node version.

## 0.1.0 (2026-12-22)

First release.

### devkit
- `install`, `uninstall`, `doctor` and `list` for six packs: `basic-memory`, `serena`, `ctx`, `rtk`, `beads` and `plugins`.
- Writes MCP entries for OpenCode, Claude Code and Codex, globally or per project. Your own entries are never overwritten without `--force`.
- Every changed file is backed up to `~/.devkit/backups`; a second run changes nothing; `--dry-run` shows the plan.
- Keeps AI tool folders out of git in a project (`.beads/`, `.serena/` and friends), without touching history.
- Data of tools that allow it lives in `~/.devkit/<tool>`; existing data is kept in use and can be copied with `--migrate`.
- `plugins` pack: installs the OpenCode and Claude Code plugins from `plugins/`; `--migrate` replaces entries that point at older plugin folders.
- `doctor --fix` runs the install commands doctor suggests, then checks again.
- macOS and Linux; bash 3.2+ and `jq`.

### plugins
- OpenCode: ssh-manager, ssh-sidebar, usage-sidebar, agents-sidebar, worktree-sidebar, beads-sidebar, project-memory.
- Claude Code: mask (also resolves symlinks to secret files and refuses `Grep` aimed at secrets), task-tracker, token-saver.
- English and Turkish for all of them.

### Testing
- Unit tests, a Linux Docker suite (lint, format, plugin tests, real installs, OpenCode v2 and Claude CLI), and an isolated local sandbox.
