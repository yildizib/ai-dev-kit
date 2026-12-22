# token-saver

Conservative, recoverable token savings for Claude Code. It never silently removes information the model might need: whatever it trims is kept on disk or replaced by a clear pointer.

## What it does

- **Redundant-read guard:** blocks the third identical read of an unchanged file.
- **Bash output:** truncates huge output (full output saved to disk), minifies large JSON, folds repetitive logs, summarizes test output and replaces an identical repeated output with a pointer.
- **Read:** returns only changed lines when a file you read changed, and trims overlapping reads.
- **Context budget:** warns as the context fills and can auto-compact between turns (default 70%). Truncation limits shrink as the window fills.
- **Statistics:** estimated tokens saved, Claude's own usage and where the savings came from, for this session, this project and all projects.
- **A skill** (`token-saving-guide`) with low-risk habits such as `/clear` between tasks.
- It does not summarize with an LLM, rewrite commands, or touch `Grep` or MCP output. Every error fails open, and `TOKEN_SAVER_DISABLE=1` turns it all off.

## Where you see it

A **Token Saver** side panel (session / project / all projects), the `/token-saver usage` text report, and short toasts when it compacts or warns.

## Install

With devkit (planned): `devkit install token-saver --claude`.

By hand, try it for one session:

```bash
claude --plugin-dir /absolute/path/to/token-saver
```

Zero dependencies, Node.js 18+.

## Use

- `/token-saver usage` prints the report, `/token-saver usage detail` opens the detail panel.
- `/token-saver status` lists the features; `/token-saver delta close` (or `open`) switches one: `delta`, `dedup`, `format`, `truncate`, `adaptive`, `guard`.
- `/token-saver context 0.70 [compact|warn|off]` sets the auto-compact threshold and mode.

## Settings

- Plugin option **Language** (`en` or `tr`, default `en`) sets the panel, report and command messages. Hook notes sent to the model stay English.
- Every intervention is logged to `log.jsonl` in the plugin data directory; `node scripts/stats.js` summarizes it.

## Develop

`npm test` (Node's test runner) and `claude plugin test .` for the panel.
