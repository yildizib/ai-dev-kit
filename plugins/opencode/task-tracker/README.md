# task-tracker (OpenCode)

Gives the model four tools to keep a plan true: `task_create`, `task_update`, `task_list`, `task_label`. Epics with subtasks, status (created, in progress, blocked, completed, cancelled), labels and issue or PR links.

- The tasks live in `.devkit/tasks.json` of the project (outside git), shared with the Claude Code and Codex task trackers. A `.claude/tasks.json` from an older Claude plugin is moved there on first use.
- Pair it with `tasks-sidebar` to watch the list in the OpenCode sidebar.
- `task-core/` is a copy of `plugins/shared/task-core`; `node scripts/check-shared.mjs` keeps the copies identical.

Install with `devkit install plugins task-tracker --opencode`. Tests: `node --test index.test.ts`.
