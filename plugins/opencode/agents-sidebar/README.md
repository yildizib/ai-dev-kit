# agents-sidebar

An OpenCode sidebar section that shows the subagents running in your project.

## What it does

Lists the project's subagent sessions: which are running, waiting for approval or a reply, and which finished, failed or were stopped, with elapsed time. Click an agent to see its live or latest activity (messages and tool calls).

## Where you see it

In the OpenCode sidebar under **Agents (N active · M past)**. Click the heading to expand it, click **All agents** for the full list.

## Install

With devkit (planned): `devkit install agents-sidebar --opencode`.

By hand, add the absolute path of this folder to `plugins` in `~/.config/opencode/cli.json`, keeping the other entries:

```json
{ "plugins": ["file:///absolute/path/to/agents-sidebar"] }
```

No dependencies to install.

## Use

Nothing to configure. Start subagents as usual and watch the list.

## Settings

**Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.config/devkit/config.json`.
