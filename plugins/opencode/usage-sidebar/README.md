# usage-sidebar

An OpenCode sidebar panel that shows your ChatGPT / Codex and Claude quota, this session's token use, and how many tokens rtk and Context Mode saved.

## What it does

- **ChatGPT / Codex quota:** remaining percentage and reset time, read from the quota headers of normal OpenAI responses or from ChatGPT's `wham/usage` service with your existing connection. It never signs in on its own and stores no token.
- **Claude quota:** the 5-hour and weekly windows, fetched live from a short-lived `claude` process (no prompt, no model call). If that fails, the last saved value is shown with a warning.
- **Token statistics:** input, output and cache-read tokens of this session.
- **Token savings:** rtk and Context Mode savings for the project, estimated saved tokens and cache hit rate.
- **Context analysis:** where this session's context goes, largest first.

## Where you see it

In the OpenCode sidebar. Click a heading to open or close a section. Open sections refresh every minute, `↻ Refresh` refreshes immediately.

## Install

With devkit (planned): `devkit install usage-sidebar --opencode`.

By hand:

```bash
npm ci --ignore-scripts
```

Add the absolute path of this folder to `plugins` in `~/.config/opencode/opencode.json`:

```json
{ "plugins": ["file:///absolute/path/to/usage-sidebar"] }
```

The panel (`./tui`) loads automatically with it.

## Use

Just open the sidebar. Optional Claude fallback: run `node /path/to/usage-sidebar/claude-statusline.ts` (Node 24+) as Claude Code's `statusLine` command. It prints a one-line status in Claude Code (`[Opus] ctx 8% | 5h 24% | 7d 41% | main`) and keeps the last quota in `~/.cache/opencode-usage-sidebar/claude.json`. Delete that file when you switch accounts.

## Settings

- **Tools:** `git`, `rtk`, `sqlite3` and `claude` are found through devkit's recorded paths (`~/.devkit/config.json`), a `DEVKIT_<TOOL>` variable such as `DEVKIT_RTK`, then `PATH`.
- **Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.devkit/config.json`.
- Estimates are rough (4 bytes ≈ 1 token) and the two tools' measurements can overlap. Missing data shows `—`.

## Develop

Node 24+: `npm ci`, `npm run check`, `npm test`.
