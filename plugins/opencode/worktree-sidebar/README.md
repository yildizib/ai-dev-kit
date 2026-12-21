# worktree-sidebar

An OpenCode sidebar section for your project's git worktrees, with a diff viewer.

## What it does

Lists every worktree of the repository with its branch, whether it is the current one, and a short diff summary against its base. Open the diff viewer to compare a worktree with a base branch: changed files, committed changes or local changes.

## Where you see it

In the OpenCode sidebar under **Working branches**. Click the heading to expand it, click **All branches** for the full list, click a worktree to open its diff.

## Install

With devkit (planned): `devkit install worktree-sidebar --opencode`.

By hand, add the absolute path of this folder to `plugins` in `~/.config/opencode/cli.json`, keeping the other entries:

```json
{ "plugins": ["file:///absolute/path/to/worktree-sidebar"] }
```

No dependencies to install. `git` must be available.

## Use

In the diff viewer: `1` local changes, `2` commits, `3` all; `b` choose the base branch, `f` choose a file, `r` reload, `Esc` close. Worktree summaries are compared against `develop` when that branch exists.

## Settings

- **Tools:** `git` is found through `PATH` (or `DEVKIT_GIT`).
- **Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.config/devkit/config.json`.

## Develop

`node --test git-diff.test.js`
