# beads-sidebar

An OpenCode sidebar section that shows your project's Beads (`bd`) task board.

## What it does

Reads the project's Beads database read-only and lists tasks by state: in progress, ready, waiting, blocked, failed, other, done and cancelled. Click a task for its details (priority, type, assignee, what it waits on, description, notes, close reason). If the project has no Beads yet, a button can set it up for you.

## Where you see it

In the OpenCode sidebar under the Beads heading. Click it to expand, click **Click for all tasks** for the full board.

## Install

Needs the `bd` command: `devkit install beads`.

With devkit (planned): `devkit install beads-sidebar --opencode`.

By hand, add the absolute path of this folder to `plugins` in `~/.config/opencode/cli.json`, keeping the other entries:

```json
{ "plugins": ["file:///absolute/path/to/beads-sidebar"] }
```

No dependencies to install.

## Use

Open a project that uses Beads and the board appears. Create and update tasks with `bd` or through your agent; the sidebar only reads them.

## Settings

- **Tools:** `bd` is found through devkit's recorded path (`~/.config/devkit/config.json`), `DEVKIT_BD`, then `PATH`. If it is missing the panel says to run `devkit install beads`.
- **Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.config/devkit/config.json`.
- `.beads/` is local state; keep it out of git.

## Develop

`node --test devkit-env.test.js`
