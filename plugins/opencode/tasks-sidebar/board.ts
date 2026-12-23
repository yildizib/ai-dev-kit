import { loadTasks, projectRoot } from "./task-core/store.ts"
import { counts, describeTask } from "./task-core/model.ts"
import type { Status, Task } from "./task-core/types.ts"

export type Board = { open: number; done: number; total: number; percent: number; preview: Task[]; all: Task[]; counts: Record<Status, number> }

const ACTIVE: Status[] = ["in_progress", "blocked", "created"]
const MARK: Record<Status, string> = { created: "○", in_progress: "◐", blocked: "✖", completed: "●", cancelled: "–" }
export const markOf = (status: Status): string => MARK[status]

/** The board of a project: what is open, what is done, and the few rows worth showing in a narrow sidebar. Subtasks only; an epic is counted through its children. */
export function readBoard(directory: string, previewRows = 6): Board {
  const data = loadTasks(projectRoot(directory))
  const parents = new Set(data.tasks.flatMap(t => (t.parentId === undefined ? [] : [t.parentId])))
  const leaves = data.tasks.filter(t => !parents.has(t.id))
  const done = leaves.filter(t => t.status === "completed").length
  const open = leaves.filter(t => t.status !== "completed" && t.status !== "cancelled").length
  const rank = (t: Task) => ACTIVE.indexOf(t.status)
  const preview = leaves.filter(t => rank(t) >= 0).sort((a, b) => rank(a) - rank(b)).slice(0, previewRows)
  const live = leaves.length - leaves.filter(t => t.status === "cancelled").length
  return { open, done, total: live, percent: live === 0 ? 0 : Math.round((100 * done) / live), preview, all: data.tasks, counts: counts(data) }
}

export const rowText = (t: Task): string => `${markOf(t.status)} ${t.title}`
export const detailText = (t: Task): string =>
  [describeTask(t), t.description, t.note === "" ? "" : `note: ${t.note}`, ...t.links.map(l => `${l.kind}: ${l.url}`)].filter(Boolean).join("\n")
