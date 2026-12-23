# task-tracker

A local-first task tracker for Claude Code. After you and the AI agree on a plan, the AI records it as an epic with subtasks and keeps every status current while it works.

## What it does

- **Two levels:** an epic and its subtasks, with a done/total count.
- **Statuses:** created, in progress, blocked, completed, cancelled, each with its own colour.
- **Details:** description, note (for example why it is blocked), links to issues and pull requests, colour-coded labels, dates (created, started, updated, completed) and a short history of who changed what (AI or you).
- **Search and filters** over titles, descriptions, labels and links; filter by status or label.
- **A skill** (`task-tracking`) that tells the AI when to create and update tasks.
- No account, no server: tasks are a JSON file in your project, `.devkit/tasks.json` (the folder ignores itself in git; shared with the OpenCode and Codex task trackers; an older `.claude/tasks.json` is moved there on first use).

## Where you see it

A live **Tasks** pane beside the chat, and a footer button `Tasks done/total` that opens it. `/board` opens the pane and prints a summary.

## Install

With devkit (planned): `devkit install task-tracker --claude`.

By hand, try it for one session:

```bash
claude --plugin-dir /absolute/path/to/task-tracker
```

Or install it from this folder as a local marketplace:

```bash
claude plugin marketplace add /absolute/path/to/task-tracker
claude plugin install task-tracker@task-tracker
```

## Use

Ask the AI to plan: "Plan this feature as an epic with subtasks." It creates the tasks with `task_create`, moves them with `task_update` and can list them with `task_list`. You can change a task's stage, label or note yourself in the pane.

## Settings

Plugin option **Language** (`en` or `tr`, default `en`) sets the language of the pane and messages. Instructions to the AI stay English.

## Develop

`claude plugin test .`
