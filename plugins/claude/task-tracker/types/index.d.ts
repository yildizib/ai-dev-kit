// Shared task model types. One reference copy in plugins/shared/task-core; the plugins carry identical copies (scripts/check-shared.mjs).
export type Status =
  | 'created'
  | 'in_progress'
  | 'blocked'
  | 'completed'
  | 'cancelled'

export type Actor = 'ai' | 'user'

export type LinkKind = 'issue' | 'pr' | 'doc' | 'other'

export type TaskLink = { kind: LinkKind; url: string; title?: string }

export type HistoryEntry = { at: string; by: Actor; text: string }

export type Task = {
  id: string
  title: string
  description: string
  status: Status
  /** Set on a subtask; absent on a top-level task (an epic once it has children). */
  parentId?: string
  labels: string[]
  links: TaskLink[]
  /** Free note, e.g. why a task is blocked. */
  note: string
  history: HistoryEntry[]
  createdAt: string
  updatedAt: string
  /** When it first went in progress. */
  startedAt?: string
  /** When it was completed; absent again once it is reopened. */
  completedAt?: string
}

export type LabelDef = { name: string; color: string }

export type Data = { tasks: Task[]; labels: LabelDef[]; nextId: number }

export type UiState = {
  query: string
  /** 'all' or a Status. */
  status: string
  /** 'all' or a label name. */
  label: string
  /** Id of the task whose details fill the pane, '' for none. */
  selected: string
  /** The list that fills the pane: an epic's id, 'other', or '' for the front page. */
  open: string
  /** The page each list is on, from 0. */
  pages: Record<string, number>
}

declare module 'claude-code' {
  interface PluginState {
    'task-tracker': { data: Shaped<Data>; ui: Shaped<UiState> }
  }
}
