# ssh-sidebar

An OpenCode sidebar section that lists your saved SSH servers. It is the display companion of [ssh-manager](../ssh-manager).

## What it does

Shows each server's number, alias and host, grouped like in the manager. Click a row for details (group, host, port, user, authentication method, SHA-256 host fingerprint). It never connects and never sees passwords or keys.

## Where you see it

In the OpenCode TUI sidebar, under **SSH servers** (collapsed at first). Click the heading to open it, click a group heading to expand it, click **Refresh ↻** to reload. Changes made in the manager refresh the list automatically while it is open.

## Install

Needs ssh-manager enabled first.

With devkit (planned): `devkit install ssh-sidebar --opencode`.

By hand:

```bash
npm ci --ignore-scripts
```

Add the absolute path of this folder to `plugins` in `~/.config/opencode/cli.json`, keeping the other entries:

```json
{ "plugins": ["file:///absolute/path/to/ssh-sidebar"] }
```

## Use

Add servers with `/ssh add` and select one with `/ssh 2`. Clicking a row only opens its details.

## Settings

**Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.config/devkit/config.json`.

## Develop

`npm run check`, `npm run format:check`.
