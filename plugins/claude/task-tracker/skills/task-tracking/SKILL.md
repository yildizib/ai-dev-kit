---
name: task-tracking
description: Use when a plan has been agreed or you are about to start, finish or get stuck on planned work, so the "Tasks" task pane stays true. Covers turning a plan into an epic with subtasks, status updates, labels and attaching issue/PR links.
---

# Task tracking

The task-tracker plugin keeps a local task list (`.devkit/tasks.json`, shared with OpenCode and Codex) that the person watches live in the "Tasks" pane. You keep it true with the `task_*` tools (`mcp__task-tracker__task_create`, `task_update`, `task_list`, `task_label`). Nothing here talks to GitHub: links are plain data you attach.

## Shape

- Two levels only: an **epic** (a top-level task that has subtasks) and its **subtasks**. A subtask cannot have subtasks; the tool refuses.
- Status is one of `created` (planned), `in_progress`, `blocked`, `completed`, `cancelled`.
- **Labels** are free and a task may have several. They are separate from the epic a task belongs to (that comes from the hierarchy). Each label has one color for the whole tracker.

## When a plan is agreed

Record it at once with a single `task_create`: the epic as the task, its steps as `subtasks`. Write titles in the person's language, short and concrete; put the detail in `description`. Do not create tasks for work you will finish in the same minute.

## While you work

1. Before you start a task: `task_update` → `in_progress`. Only one or two tasks should be `in_progress` at a time.
2. When it is done and verified: `completed`. Update right then, not in a batch at the end.
3. When you cannot continue: `blocked`, and put the reason in `note` ("waiting for API key from the user").
4. When the plan changes: add subtasks with `task_create` and `parent`, mark dropped ones `cancelled`; never silently delete.
5. When the last subtask completes, the tool says so: mark the epic `completed` too if its goal is met.

## Labels

Call `task_list` first and reuse the labels you see (`backend`, `bug`, `acil`, …). Invent a new one only when none fits; a new label gets a color automatically. To pick a color yourself or recolor: `task_label` (red, orange, yellow, green, blue, purple, pink, gray, or `#rrggbb`).

## Issue and PR links

Attach a link only when you really have the URL. Get it from a command, never from memory:

- Issue the person named or you were given: use that URL.
- PR for the current branch: `gh pr view --json url,title` (it fails when there is none; then attach nothing).
- A PR you just opened: the URL `gh pr create` printed.

Then `task_update` with `add_links: [{ "kind": "pr", "url": "...", "title": "..." }]` (`kind` is `issue`, `pr`, `doc` or `other`). Attach it to the subtask the PR implements, or the epic if it covers all of it. A merged PR is a good moment to mark the task `completed`.
