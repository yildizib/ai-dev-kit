# ai-dev-kit: Plan

Status: draft. Nothing has been implemented yet.

There are two independent workstreams: **A) copying the plugins** and **B) devkit**. Neither blocks the other.

## 0. Overall layout

```
ai-dev-kit/
  docs/
    devkit-plan-product.md
  plugins/
    opencode/
      ssh-manager/  ssh-sidebar/  usage-sidebar/
      agents-sidebar/  worktree-sidebar/  beads-sidebar/  project-memory/
    claude/
      mask/  task-tracker/  token-saver/
    codex/                         (empty for now)
  devkit/
    devkit                         (entry point, bash)
    lib/        common.sh  config.sh  agents.sh  gitignore.sh
    packs/      basic-memory.sh  serena.sh  ctx.sh  rtk.sh  beads.sh
    templates/  <pack>/<agent>.tmpl
    test/
    README.md
```

---

## A) Copying the plugins

**Decisions:** copy (do not move), do not carry over git history, leave the old folders untouched.

| Source (the old standalone project folders) | Target (`ai-dev-kit/plugins/`) |
|---|---|
| opencode-ssh-manager | opencode/ssh-manager |
| opencode-ssh-sidebar | opencode/ssh-sidebar |
| opencode-usage-sidebar | opencode/usage-sidebar |
| agents-sidebar | opencode/agents-sidebar |
| worktree-sidebar | opencode/worktree-sidebar |
| beads-sidebar | opencode/beads-sidebar |
| project-memory | opencode/project-memory |
| claude-code-mask-plugin | claude/mask |
| claude-code-task-plugin | claude/task-tracker |
| claude-code-token-saver-plugin | claude/token-saver |

### Steps

1. Copy with `rsync -a --exclude .git --exclude node_modules --exclude coverage`.
2. Run `npm ci --ignore-scripts` in `ssh-manager`, `ssh-sidebar` and `usage-sidebar`.
3. Run the tests (ssh-manager, worktree-sidebar `git-diff.test.js`, mask `test/`, token-saver `test/`).
4. Back up `~/.config/opencode/opencode.json` and `cli.json`, then point the seven `file://` paths to the new location.
   - `opencode.json`: ssh-manager, usage-sidebar
   - `cli.json`: agents-sidebar, worktree-sidebar, beads-sidebar, project-memory, ssh-sidebar
5. Scan READMEs and code for references to the old paths. Leave GitHub references such as `--marketplace yildizib/claude-code-mask-plugin` alone.
6. Restart OpenCode and verify the plugins load.
7. Do not delete the old folders. Decide once everything works.

**Assumptions:** the Claude plugins are copied too. Folder names are shortened. `package.json` names stay the same.

---

## B) devkit

### B1. Commands

```
devkit install   <pack>... | all   [flags]
devkit uninstall <pack>... | all   [flags]
devkit doctor    [<pack>...]       [flags]
devkit list
devkit help | --version
```

The command is spelled `uninstall`. A `remove` alias can be added if wanted.

**Common flags**

| Flag | Meaning |
|---|---|
| `--opencode` `--claude` `--codex` | Which agent environments to write to. Can be combined. |
| `--global` | Write at user level. |
| `--project <path>` | Write into that project (`.` is valid). |
| `--dry-run` | Print what would happen as `[plan]` lines without writing anything. |
| `--yes` | Proceed without prompting. |
| `--deep` | Runtime health checks for `doctor`. |
| `--json` | Machine-readable output for `doctor` and `list`. |

**Rules**

- Without an agent flag, only the tool layer is installed and no agent configuration is written.
- With `--project`, a pack name is required, so `all` is never applied by accident. Without a pack name it is an error.
- If `--global` and `--project` are both given, both apply. If neither is given, the pack's default scope applies.

Examples:

```
devkit install all --opencode --claude --codex
devkit install ctx rtk --claude
devkit install serena                              # tool only
devkit install beads serena --project . --opencode
devkit uninstall beads --project . --opencode
devkit doctor --project . --opencode --deep
```

### B2. Install layers

1. **Tool layer:** independent of any agent. Each pack keeps its existing install method.
2. **Environment layer:** per agent. MCP entry, hook, skill, instruction block.

### B3. Packs and default scopes

| Pack | Tool | Install method (current) | Default scope | Agent configuration |
|---|---|---|---|---|
| ctx | context-mode | npm global | global | MCP, skills (`ctx-doctor`, `ctx-stats`, `ctx-upgrade`) |
| rtk | rtk | Homebrew | global | instruction block (`rtk` prefix), hook |
| basic-memory | basic-memory | uv tool | global | MCP |
| beads | bd | Homebrew | project | MCP (`launch-mcp` wrapper), `bd init` |
| serena | serena | uv tool | project | MCP, `.serena/project.yml` |

### B4. Pack interface

Each `packs/<name>.sh` defines these functions:

| Function | Purpose |
|---|---|
| `pack_describe` | One-line description. |
| `pack_default_scope` | `global` or `project`. |
| `pack_install_tool` | Installs the tool, skips it if already installed. |
| `pack_configure <agent> <scope>` | Writes the configuration for that agent. |
| `pack_unconfigure <agent> <scope>` | Removes only entries managed by devkit. |
| `pack_uninstall_tool` | Removes the tool. |
| `pack_project_paths` | Paths created inside a project, with an ignore recommendation. |
| `pack_doctor <agent> <scope>` | Runs the checks and returns OK/WARN/FAIL. |

If an agent has no meaning for a pack (for example a hook that only exists in Claude), it is not skipped silently: a warning is printed, not an error.

### B5. `install` flow

1. Resolve the flags and the pack list. An unknown pack is an error.
2. If `--project` is given, check that the directory exists.
3. For each pack, in order:
   - `pack_install_tool`
   - `pack_configure` for each agent flag, if any
   - the `.gitignore` step (B7) for project scope
4. A timestamped backup of the target file is taken before every write.
5. Summary: what was installed, what was written, what was skipped.

Every step is idempotent: a second run breaks nothing and reports "already up to date" when there is no change.

### B6. `uninstall` flow

- Only keys and blocks managed by devkit are removed. Manually added MCP entries are left alone.
- Managed keys are recognized by a `devkit-` prefixed marker.
- The `devkit (managed)` block in `.gitignore` is reverted.
- Removing the tool asks first by default (skipped with `--yes`), because the tool may be used elsewhere.
- `--keep-tool` removes only the configuration.

### B7. Project scope and `.gitignore`

Each pack reports its project artifacts through `pack_project_paths`, with an "ignore / do not ignore" default.

1. Is the project a git repository? If not, this step is skipped and an info message is printed.
2. For each path, ask git for its real decision with `git check-ignore -q <path>` (this covers global ignore and `info/exclude`).
3. If it is already ignored, leave it alone.
4. If the path is tracked by git, leave it alone and print a warning.
5. Otherwise append a managed block to `.gitignore`:

```
# >>> devkit (managed) >>>
.serena/cache/
# <<< devkit (managed) <<<
```

- AI tool state is machine-local and is never committed. devkit adds these paths, per pack, when they are not already ignored:

  | Pack / agent | Ignored paths |
  |---|---|
  | beads | `.beads/`, `.beads.gate.lock`, `.dolt/` |
  | serena | `.serena/` |
  | rtk | `.rtk/` |
  | ctx | `.context-mode/` |
  | basic-memory | `.basic-memory/` |
  | Claude Code | `.claude/`, `CLAUDE.local.md` |
  | OpenCode / Codex | `.opencode/`, `.codex/` |
  | other agents | `.agents/`, `.cursor/`, `.windsurf/`, `.gemini/`, `.continue/`, `.aider*` |
  | secrets | `.env`, `.env.*` (except `.env.example`) |

- If one of these paths is already tracked by git, devkit does not touch history. It prints the `git rm -r --cached <path>` command to run.
- Project-level agent configuration files (`opencode.json`, `.mcp.json`, `.claude/settings.json`) are not touched, only listed in the summary.

### B8. `doctor`

Read-only, no `--fix`. The output pairs every problem with the `devkit` command that fixes it.

**Layers**

1. **Tool:** is it on PATH, is the version readable, is the install method consistent.
2. **Agent configuration:** is the MCP entry present, is the command path executable, is it managed by devkit, are the hook/skill/instruction block in place.
3. **Runtime health (`--deep`):** does the MCP server start (10 s timeout, in parallel). Pack-specific probes: `bd status`, `rtk gain`, the basic-memory project list, the serena language server and project file, a ctx health check.
4. **Project (`--project`):** the `.gitignore` block, presence of `.beads`/`.serena`, whether config files are valid JSON/TOML.

**Rules**

- Exit code: 0 = all OK, 1 = warnings, 2 = errors.
- Agents that were not requested are not checked. "Not installed" is not an error.
- Tokens, keys and environment variable values are never printed.

Example output:

```
beads    OK    tool 1.4.0 (brew)
         OK    opencode MCP entry
         WARN  claude MCP entry missing → devkit install beads --claude
serena   FAIL  binary missing           → devkit install serena
```

### B9. `--dry-run`

One contract for every command: nothing is run, nothing is written, `[plan]` lines are printed.

| Command | What `--dry-run` does |
|---|---|
| `install` | Shows the tools to install, the keys to write and the `.gitignore` lines. |
| `uninstall` | Shows the keys and the ignore block that would be removed. |
| `doctor` | Lists the checks that would run (especially `--deep`) without running them. |

Example:

```
[plan] beads   tool: command -v bd; bd --version
[plan] beads   opencode: read mcp.beads in ~/.config/opencode/opencode.json
[plan] beads   deep: start launch-mcp beads (10 s timeout)
[plan] gitignore: check whether .serena/cache/ is ignored in ./.gitignore (git check-ignore)
```

Implementation: a single `run` wrapper in `lib/common.sh`. With `DRY_RUN=1` it prints the command instead of running it. Every pack sends its side-effecting commands through it. A shell test verifies that the filesystem and PATH are unchanged after a dry run.

### B10. `list`

Shows packs, installed version, detected agent entries and scope as a table (supports `--json`).

### B11. Technical decisions

- `sh`/bash only. A `jq` dependency is recommended for JSON editing. A safe add/remove helper for TOML (Codex) lives in `lib/config.sh`.
- Every write is backed up and idempotent. `set -euo pipefail` and clean exit codes.
- Templates sit next to the pack: `templates/<pack>/{opencode,claude,codex}.tmpl`. Per-agent differences are managed in one place. Adding a new agent means adding a writer to `lib/agents.sh`.
- Tests: `shellcheck` clean, `--dry-run` and idempotency tests under `test/`, an install test in a temporary HOME.
- Platform: macOS and Linux. Detect the OS with `uname`, prefer Homebrew (Linuxbrew on Linux) where it is already used, and keep OS-specific code in `lib/common.sh`. Avoid macOS-only tools (use POSIX-compatible `sed`, `date`, `stat` options). Test on both.

### B12. The devkit home: config, state and tool data

Everything devkit owns lives in `~/.devkit` (override with `DEVKIT_HOME`), created with mode 700:

```
~/.devkit/
  config.json     language, recorded tool paths, data folders (read by the plugins)
  state.json      every agent entry devkit wrote, so uninstall removes only those
  backups/        timestamped copies of every file devkit changed
  basic-memory/   Basic Memory config and database   (BASIC_MEMORY_CONFIG_DIR)
  serena/         Serena global config and logs      (SERENA_HOME)
```

`config.json` example: `{ "lang": "en", "tools": { "bd": "/resolved/path/to/bd" }, "data": { "basic-memory": "/home/me/.devkit/basic-memory" } }`.

Where a tool lets us choose its data folder, devkit points it at `~/.devkit/<tool>` through the `env` of the MCP entry it writes. Not every tool can be moved:

| Pack | Relocatable data | How | Notes |
|---|---|---|---|
| basic-memory | yes | `BASIC_MEMORY_CONFIG_DIR` | config and database; your notes folders are separate and stay where they are |
| serena | yes | `SERENA_HOME` | per-project `.serena/` stays in the project (git-ignored) |
| ctx | no | none | Context Mode's own `setup` writes the agent config, so devkit delegates to it; data stays in `~/.context-mode` |
| rtk | no | none | tool only; data stays in its standard folder |
| beads | no | none | the database is per project in `.beads/` (git-ignored) |

**Existing data is never moved silently.** If the tool already has data in its old folder (for example `~/.basic-memory`), devkit keeps using it and says so. `devkit install <pack> --migrate` copies it into `~/.devkit/<tool>`; the original stays in place.

Rules shared with the plugins:
- After installing a tool, devkit records its absolute path under `tools`. Plugins resolve a tool in this order: `DEVKIT_<TOOL>` environment variable, the recorded path, `PATH`. If nothing is found they say "run `devkit install <pack>`".
- `lang` is set with `devkit install --lang en|tr`. Plugins pick the language in this order: `DEVKIT_LANG`, `lang` in `config.json`, the system locale, then `en`. The mask mod runs in a sandbox without file or environment access, so its language is a plugin option.
- Older plugin versions read `~/.config/devkit/config.json`; plugins still fall back to it when `~/.devkit/config.json` does not exist.
- `doctor` checks that every recorded path exists and is executable, and that the data folders exist.
- Each plugin keeps its own copy of `devkit-env.js` and `i18n.js`. `scripts/check-i18n.mjs` verifies that the copies are identical and that the `en` and `tr` locale files have the same keys.

### B13. Implementation order

1. Skeleton: `devkit`, `lib/common.sh` (logging, `run`, dry-run, backup), `help`.
2. `lib/agents.sh` and `lib/config.sh`: paths and writers, starting with opencode.
3. `ctx` and `rtk` packs (global, simple).
4. `list` and `doctor` (tool + agent layers).
5. `beads` and `serena` (project scope, `.gitignore` logic).
6. `basic-memory` pack.
7. `uninstall`.
8. Claude and Codex writers.
9. `--deep`, `--json`, tests, README.

---

## C) Release 0.2.0 (released): stability and shared task tracker

Goal: a devkit that keeps working when upstream tools change, tells you when something is broken, and has one task tracker for all three agents. Work in this order; each step is its own commit on `develop`.

| # | Item | Decision |
|---|---|---|
| 1 | Pinned tool versions | `devkit/versions.json` holds tested versions of every tool. Install uses them by default; `--latest` installs the newest. `doctor` warns when the installed version differs from the tested one. Replaces `@latest`, `--prerelease=allow` and unpinned `npm`/`uv` installs. |
| 2 | CI | Done (first run still to see on GitHub). `.github/workflows/ci.yml`: a pull request runs Linux `qa` for the changed parts only (`scripts/ci-parts.sh`: `devkit`, `repo`, `opencode/<plugin>`, `claude/<plugin>`; `repo` always). A push to `main` (the release merge) or a manual run runs everything: Linux `qa`, `e2e`, `existing`, and, until 0.2.0, on macOS the unit tests under bash 3.2 and a real install in `sandbox.sh`. The macOS jobs were removed after GitHub's macOS arm64 runners were often not available (the job waited 15 minutes and was cancelled, four runs in a row); macOS is checked by hand before a release. One `ci ok` job is the required check. No weekly schedule (decided). Lint stays on Linux, because shellcheck and shfmt versions differ between Debian and Homebrew. Also done: the Linux image moved to Node 24 and `ctx` checks the Node version (context-mode needs 24.15); the e2e now fails when devkit prints a warning. The e2e also checks that `bd` and `rtk` really run, not only that they are installed. |
| 3 | `doctor` finds broken paths | Done. A full `doctor` reads the agents' own files (not only what devkit wrote) and reports plugin entries, MCP commands, `statusLine` scripts and local marketplaces whose absolute path is gone, as `paths` rows with the fix: `devkit install ... --migrate` where devkit knows the entry, a manual hint otherwise. `--migrate` now also replaces a Claude Code marketplace of the same name that comes from elsewhere. Checked with the real Claude CLI in `e2e.sh` step 6d. Not covered: commands found through PATH, paths with `$VARS`, project-level `.claude/settings.json`. |
| 4 | Backups | Done. `devkit backups [list] [--json]` and `devkit restore <backup\|timestamp\|original path> [--to path]`. Each backup has a `.origin` file with its source path; the newest 10 per file are kept; same-second backups get a `.NNN` counter. Backups from before 0.2.0 have no origin and need `--to`. |
| 5 | Lock | Done. `lib/lock.sh`: `mkdir ~/.devkit/.lock` with the pid inside; writing commands (and `doctor --fix`, whose child runs share the parent lock) hold it, a stale one is taken over, `--dry-run` and read-only commands skip it. Fails fast instead of waiting. |
| 6 | `install.sh` and `devkit self-update` | Done. `install.sh` (repo root) downloads a release tag from GitHub (newest via the `/releases/latest` redirect, no API token), unpacks to `~/.devkit/ai-dev-kit/<tag>`, switches `current`, links `~/.local/bin/devkit`, keeps two releases. `self-update` runs the installer that ships with the installed release; it refuses on a git clone. No checksum yet (HTTPS only). Tested with local `file://` archives (`DEVKIT_ARCHIVE_URL`) and once against the real v0.1.0. The README one-liner points at `main`, so it works only after the first release that contains `install.sh`. |
| 7 | Statusline | Done. `statusline` is a plugin of kind `setting` (`claude:statusline`, `codex:statusline` in the registry), so install, `--skip`, enable, disable, uninstall, list and doctor treat it like the others. Claude: `statusLine.command` runs `claude-statusline.ts` from its own copy of the usage-sidebar sources (`~/.devkit/plugins/claude/statusline`, Node 24); the script prints model, context %, 5h/7d quota and git branch and still saves the quota for the OpenCode sidebar. Codex: a `# >>> devkit:statusline >>>` block with `[tui] status_line` (Codex 0.177.4 items; no script hook exists). OpenCode: nothing. The user's own setting is kept unless `--force` and restored on uninstall (Claude: the old object is saved in `state.json`; Codex: the line is commented out with `#devkit-replaced# `). Checked with real Node and the real Codex CLI in `e2e.sh` 3c/3d. Not done: a "tokens saved" or "open tasks" part in the line (the plugins that own that data can add it), and a check of Codex item names against the installed version (no way to list them without the TUI). |
| 8 | mask | Done. Rule-based masking never depends on Ollama, python3 or the readers. The extractor reports exit 3 (no PDF reader), 4 (no OCR reader); python3 missing is a spawn failure or 127. PDF: `pdftotext`, else macOS PDFKit; pictures: `tesseract` (`tur+eng` if installed) or macOS Vision (`tools/ocr.swift`), the local model only when no OCR reader exists. One `toast.limited` per session and one not-scanned toast per file with the reason. `devkit doctor` rows for python3, PDF, OCR and Ollama (optional). Not done: a check on Linux with a real tesseract. |
| 9 | task-tracker for all agents | Done. Codex research: a plugin is `.codex-plugin/plugin.json` + `skills/` + `.mcp.json`, installed from a local marketplace (`.agents/plugins/marketplace.json`) with `codex plugin marketplace add` and `codex plugin add name@marketplace`; there are no hooks or panes. `plugins/shared/task-core` (types, model, tools, store) is the one reference; copies live in each plugin's `task-core/` and `scripts/check-shared.mjs` (also in `qa.sh`) keeps them identical (Claude's `types/index.d.ts` must be self-contained, so it is the shared types plus its own `declare module` block). Tasks: `.devkit/tasks.json`, in a folder with its own `.gitignore` (`*`); the old `.claude/tasks.json` moves on first read. Adapters: Claude (existing pane, now on the core), OpenCode (`task-tracker` tools plus `tasks-sidebar` pane), Codex (stdio MCP server `server.ts` run by Node 24, plus the skill). devkit: `codex:task-tracker:plugin`, `opencode:task-tracker:server`, `opencode:tasks-sidebar:tui` in the registry; a `devkit` Codex marketplace under `~/.devkit/plugins/codex`. Checked with the real Codex CLI (install, list, reinstall, uninstall in a throw-away HOME). Not verified: Codex actually calling a tool in a session (no login in the throw-away HOME), so the working folder Codex gives the server is assumed to be the project; the server refuses to write inside a plugin folder. `beads` stays an optional pack. |

Found while doing item 1: the unit tests (`devkit/test/run.sh`) did not run in isolated mode, so `locate` also looked in `/opt/homebrew/bin` and `/usr/local/bin` and found real tools on the developer's machine (a real `context-mode` hid a missing stub). Fixed: `run.sh` now exports `DEVKIT_ISOLATED=1`. Rule from now on: every test runner (unit, Docker, sandbox) must set it, and a test must never depend on what is installed on the host.

## Open questions and suggested defaults

| # | Question | Suggestion |
|---|---|---|
| 1 | Copy the Claude plugins too, and shorten folder names? | Yes, yes. |
| 2 | Install only the tool when no agent flag is given? | Yes. |
| 3 | Are `beads` and `serena` project-scoped by default? | Yes. |
| 4 | Commit `.beads/` and `.serena/`? | Decided: no, all AI tool state is ignored. |
| 5 | Should project config files (`opencode.json` etc.) go into git? | Leave alone, only list them. |
| 6 | Is the `jq` dependency acceptable? | Yes. |
| 7 | macOS only, or Linux too? | Decided: macOS and Linux from the start. |
| 8 | `doctor --fix`? | Done: it runs the `devkit install ...` fixes doctor suggests, then checks again; other hints stay manual. |
| 9 | Is `--deep` off by default? | Off. |
| 10 | Is `~/.config/agent-tools/launch-mcp` part of devkit for `beads`? | No. It is a personal wrapper that starts servers by name from one `mcp.json`. devkit writes entries with the tool's absolute path and explicit environment, so no wrapper is needed. |
| 11 | What each tool actually creates inside a project | Verified on Linux with the real tools: `bd init` creates `.beads/` and `.beads.gate.lock` (plus `.agents/`, `CLAUDE.md` unless `--skip-agents`, which devkit passes); `serena` creates `.serena/`; `rtk` and `context-mode` create nothing in the project (context-mode keeps its database in `~/.claude/context-mode`). `.rtk/` and `.context-mode/` stay in the ignore list as a precaution. |
| 12 | How do plugins get installed? | Done: the `plugins` pack copies each plugin to `~/.devkit/plugins/<agent>/<name>` and lists it (`file://`, key `plugins`: server plugins in `opencode.json`, terminal UI plugins in `cli.json`); Claude Code plugins go through a local marketplace and `claude plugin install`, with `lang` set as a plugin option. An older entry for the same plugin is never loaded twice: it is left alone unless `--migrate` replaces it (backup first). |
| 13 | Can one plugin be installed, turned off or removed on its own? | Done: every plugin is in one registry (`PLUGIN_REGISTRY` in `packs/plugins.sh`, checked against the `plugins/` folders by a test). `install`, `uninstall`, `doctor` and `list` take plugin names, `install plugins --skip a,b` leaves some out, and `devkit enable\|disable plugins <name>... \| all` switches a plugin without removing it (OpenCode: the `plugins` entry; Claude Code: `claude plugin disable --scope user`). Disabled and skipped plugins are kept in `state.json`, so a later install or `doctor --fix` does not bring them back. Verified with the real OpenCode v2 and Claude CLI in `e2e.sh` step 6c. |
| 14 | token-saver: should it steer the model? | Deferred. Findings: the budget warning puts "delegate to a subagent" and "suggest /compact" into the model's context (`post-tool.js`); the read guard denies a third identical read on the claim that the content is still above (`pre-read.js`); delta reads narrow a request silently; `format` and `dedup` rewrite Bash output. Plan when it is picked up: the budget warning goes to the user only, with a threshold from real usage and window size; `guard`, `delta`, `format` and `dedup` default to off (`guard` never denies); `truncate` and lossless JSON minify stay on; the skill drops its subagent and `/compact` advice; the Bash layer steps back when `ctx` or `rtk` is detected; a regression test proves no steering text reaches the model. Needs a CHANGELOG note, because defaults change. |
