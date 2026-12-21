# project-memory

An OpenCode sidebar section that shows your project's memory notes and past OpenCode sessions.

## What it does

Reads notes from Basic Memory vaults and from the project's Serena memories (`.serena/memories`), then groups them by project and by kind: decisions, lessons learned, technical notes, bugs and fixes. Click a note to read it, search across everything, or open an earlier OpenCode session of this project.

## Where you see it

In the OpenCode sidebar under your project's name. Your active project comes first, then general memory, then other projects. Notes over 4 MB and symbolic links are skipped.

## Install

With devkit (planned): `devkit install project-memory --opencode`.

By hand, add the absolute path of this folder to `plugins` in `~/.config/opencode/cli.json`, keeping the other entries:

```json
{ "plugins": ["file:///absolute/path/to/project-memory"] }
```

No dependencies to install.

## Use

Keep notes where Basic Memory expects them, for example `Projects/<owner>/<project>/decision.md`, and they appear under that project. Use **Search memory** for titles, content and tags.

## Settings

**Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.config/devkit/config.json`. Note kinds are detected from English and Turkish keywords in title, path and tags.
