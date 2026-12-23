# task-tracker (Codex)

A Codex plugin with an MCP server and a skill. The server gives the model `task_create`, `task_update`, `task_list` and `task_label`; the skill explains when to use them. Codex has no pane, so the list is read with `task_list` (or in OpenCode's `tasks-sidebar`).

- The tasks live in `.devkit/tasks.json` of the project Codex runs in (found by walking up to the nearest `.git` or `.devkit`), shared with the Claude Code and OpenCode task trackers.
- Needs Node 24 or newer (the server is a TypeScript file run by Node, no dependencies).
- The server refuses to write when Codex starts it inside the plugin folder.
- `task-core/` is a copy of `plugins/shared/task-core`; `node scripts/check-shared.mjs` keeps the copies identical.

Install with `devkit install plugins task-tracker --codex`: devkit copies the plugin to `~/.devkit/plugins/codex/task-tracker`, points `.mcp.json` at the copy and registers a local marketplace named `devkit` with `codex plugin marketplace add` and `codex plugin add`. Tests: `node --test server.test.ts`.
