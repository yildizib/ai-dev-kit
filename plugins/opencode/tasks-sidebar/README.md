# tasks-sidebar (OpenCode)

A sidebar section that shows the task list of the project: progress, the open subtasks first, and a picker with the full record of any task. It only reads `.devkit/tasks.json` (every 3 seconds); the `task-tracker` plugin of OpenCode, Claude Code or Codex writes it.

- Language follows the devkit language (English, Turkish).
- `task-core/` is a copy of `plugins/shared/task-core`; `node scripts/check-shared.mjs` keeps the copies identical.

Install with `devkit install plugins tasks-sidebar --opencode`. Tests: `node --test board.test.ts`.
