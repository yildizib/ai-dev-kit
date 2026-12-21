# AGENTS.md

This file changes over time. Keep it short and delete outdated information.

## Project

`ai-dev-kit`: an installer CLI for AI agent tools (`devkit/`) and agent plugins (`plugins/`). Overview: `README.md`. Plan and decisions: `docs/devkit-plan-product.md`.

## Layout

- `devkit/`: pure shell CLI. `lib/` shared helpers, `packs/` one script per tool, `templates/` per-agent config templates, `test/` tests.
- `plugins/opencode|claude|codex/`: per-agent plugins. Each plugin is self-contained in its own folder.

## Rules

- `devkit` uses bash only, with `jq` for JSON. Every script starts with `set -euo pipefail`.
- Every command with side effects goes through the `run` wrapper in `lib/common.sh`, so `--dry-run` works everywhere.
- Installs and writes must be idempotent. Take a timestamped backup before writing a file.
- Uninstall removes only keys managed by devkit and `devkit (managed)` blocks. Never touch the user's own settings.
- For `.gitignore` changes, check with `git check-ignore` first. Leave paths that are already ignored or tracked by git alone.
- Supported platforms are macOS and Linux. Avoid macOS-only or GNU-only command options; keep OS-specific code in `lib/common.sh`.
- Never write tokens, keys or environment variable values to output or logs.
- Back up user configuration (`~/.config/opencode`, `~/.claude`, `~/.codex`) before changing it, and summarize the change.

## Project memory

Use Basic Memory (project `main`, folder `Projects/yildizib/ai-dev-kit/`, the layout the project-memory sidebar reads) for project notes and decisions, written in English. Check it before starting work.

## Working style

- Do not use parallel agents or subagents. Work sequentially in the main session.
- Keep personal paths and personal data out of every branch, doc and test fixture.

## Branches

`develop` is the default branch and the working branch. `main` holds releases only: it changes by merging `develop` at release time, never by direct commits or ad-hoc merges. `gh-pages` holds only the landing page (EN default, TR translation) and nothing else.

## Checks

- `shellcheck -x` must be clean for `devkit/devkit`, `devkit/lib/*.sh`, `devkit/packs/*.sh` and `devkit/test/run.sh`.
- `bash devkit/test/run.sh` and `node scripts/check-i18n.mjs` must pass.
- Tests in `devkit/test/` run against a temporary HOME with fake tools and never write to the real user configuration.
- After a change, run `devkit doctor` and `--dry-run` for the affected pack.

## Language

All project content is written in English: code, comments, docs, README, CLI output and messages, commit messages, and the landing page default. The landing page may offer a Turkish translation (EN is the default). Chat with the maintainer can be in Turkish, but everything you write down is English: notes, memory entries, records, issues, PR descriptions and commit messages.

## Open work

See the "Open questions" table at the end of `docs/devkit-plan-product.md`.
