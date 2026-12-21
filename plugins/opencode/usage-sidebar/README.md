# ChatGPT / Codex and Claude usage panel

A local server and terminal plugin for OpenCode 2.5.1. Add the plugin directory once
to the `plugins` list in `opencode.json` (as a `file://` URL). `./tui` loads
automatically. Install it with `devkit` where possible.

Click a heading to open or close the panel. While open it refreshes every minute;
`↻ Refresh` queries immediately.

- With the `chatgpt-token-sharing` connection it reads the `x-codex-*` quota headers
  of normal OpenAI responses. Without those headers no percentage is shown. Refreshing
  does not send a new model request.
- With other OpenAI OAuth connections it queries ChatGPT's `wham/usage` service using
  the existing connection. The plugin never signs in on its own and stores no token.
- Input, output and cache-read counts come from the OpenAI messages OpenCode loaded
  for this session. They are not your subscription quota.
- Claude quota is fetched live on every refresh from a short-lived `claude` process
  with a `get_usage` request. No prompt is sent and no model is called. `claude` must be
  installed and signed in. This request is experimental in Claude Code; if it fails,
  the last saved record is shown with a warning.
- Optional fallback: run `node /path/to/usage-sidebar/claude-statusline.ts` (Node 24+)
  as Claude Code's `statusLine` command. If you already have a status line, pass the same
  JSON input to this command as well. It stores only the 5-hour and weekly quota values,
  reset times and the report time in `~/.cache/opencode-usage-sidebar/claude.json`.
  Successful live queries update this file too; expired quotas are hidden. Delete the file
  to clear the previous report when you switch accounts.
- ChatGPT / Codex and Claude start open. The five headings open independently.
  The weekly bar shows the remaining quota: 0–25% red, 26–50% orange, 51–75% yellow,
  76–100% green. Cache Hit is cached input divided by total input in the session.
  Compaction is the summarization count. Context analysis lists the estimated token
  distribution of the session from largest to smallest.
  Project savings come from `rtk gain --project --format json` (tokens) and from Context
  Mode's read-only `context.db` (bytes). Ratios are not averaged. Estimated savings and
  tokens saved are computed from the project-wide input and output difference of both
  tools (4 bytes ≈ 1 token); the percentage is relative to total input. The tools'
  measurements may overlap. Cache Hit and Compaction are not counted. Missing data shows `—`.

## Requirements

`git`, `rtk`, `sqlite3` and `claude` are looked up with devkit's recorded paths
(`~/.config/devkit/config.json`), an optional `DEVKIT_<TOOL>` environment variable
(for example `DEVKIT_RTK`), then `PATH`.

## Language

English by default, Turkish is included. Choose with `DEVKIT_LANG=tr`, `"lang"` in
`~/.config/devkit/config.json`, or the system locale.

## Development

Node 24+: `npm ci`, `npm run check`, `npm test`.
