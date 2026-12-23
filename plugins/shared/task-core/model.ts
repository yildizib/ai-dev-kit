// Shared task model. Reference copy: plugins/shared/task-core (see scripts/check-shared.mjs).
import type {
  Actor,
  Data,
  LinkKind,
  Status,
  Task,
  TaskLink,
  UiState,
} from './types.ts'

export const STATUSES: readonly Status[] = [
  'created',
  'in_progress',
  'blocked',
  'completed',
  'cancelled',
]

export const STATUS_TEXT: Record<Status, string> = {
  created: 'Created',
  in_progress: 'In progress',
  blocked: 'Blocked',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export const PALETTE: Record<string, string> = {
  red: '#e5534b',
  orange: '#e08a1e',
  yellow: '#b8931f',
  green: '#3fa66b',
  blue: '#3b82f6',
  purple: '#8b5cf6',
  pink: '#d6458f',
  gray: '#6b7280',
}

const PALETTE_ORDER = Object.keys(PALETTE)
const GRAY = '#6b7280'

export const LINK_KINDS: readonly LinkKind[] = ['issue', 'pr', 'doc', 'other']

export const emptyData = (): Data => ({ tasks: [], labels: [], nextId: 1 })

export const initialUi = (): UiState => ({
  query: '',
  status: 'all',
  label: 'all',
  selected: '',
  open: '',
  pages: {},
})

const now = () => new Date().toISOString()

export const isStatus = (value: unknown): value is Status =>
  typeof value === 'string' && (STATUSES as readonly string[]).includes(value)

const isLinkKind = (value: unknown): value is LinkKind =>
  typeof value === 'string' && (LINK_KINDS as readonly string[]).includes(value)

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback

/** When a task stored without the time reached a status, as its history tells. */
function reachedAt(task: Task, status: Status): string | undefined {
  const moves = task.history.filter(x => x.text.includes(' → '))
  const reached = moves.filter(x => x.text.endsWith(`→ ${STATUS_TEXT[status]}`))
  // The first start counts, and the last completion.
  const found = status === 'completed' ? reached.at(-1) : reached[0]
  if (found) return found.at
  return task.status === status && moves.length === 0 ? task.createdAt : undefined
}

/** Coerces whatever a file held into Data, dropping what cannot be a task. */
export function normalise(raw: unknown): Data {
  if (typeof raw !== 'object' || raw === null) return emptyData()
  const source = raw as Record<string, unknown>
  const tasks: Task[] = []
  for (const item of Array.isArray(source.tasks) ? source.tasks : []) {
    if (typeof item !== 'object' || item === null) continue
    const t = item as Record<string, unknown>
    const id = str(t.id)
    const title = str(t.title)
    if (id === '' || title === '') continue
    const at = str(t.createdAt, now())
    const task: Task = {
      id,
      title,
      description: str(t.description),
      status: isStatus(t.status) ? t.status : 'created',
      parentId: str(t.parentId) === '' ? undefined : str(t.parentId),
      labels: Array.isArray(t.labels)
        ? t.labels.filter((l): l is string => typeof l === 'string')
        : [],
      links: cleanLinks(t.links),
      note: str(t.note),
      history: Array.isArray(t.history)
        ? t.history.flatMap(h => {
            const e = h as Record<string, unknown>
            return typeof e === 'object' && e !== null && str(e.text) !== ''
              ? [
                  {
                    at: str(e.at, at),
                    by: (e.by === 'user' ? 'user' : 'ai') as Actor,
                    text: str(e.text),
                  },
                ]
              : []
          })
        : [],
      createdAt: at,
      updatedAt: str(t.updatedAt, at),
    }
    const startedAt = str(t.startedAt) || reachedAt(task, 'in_progress')
    const completedAt = str(t.completedAt) || reachedAt(task, 'completed')
    if (startedAt) task.startedAt = startedAt
    if (completedAt && task.status === 'completed') task.completedAt = completedAt
    tasks.push(task)
  }
  const labels = (Array.isArray(source.labels) ? source.labels : []).flatMap(
    l => {
      const e = l as Record<string, unknown>
      return typeof e === 'object' && e !== null && str(e.name) !== ''
        ? [{ name: str(e.name), color: str(e.color, GRAY) }]
        : []
    },
  )
  const highest = tasks.reduce((max, t) => {
    const n = Number(t.id.replace(/^T-/, ''))
    return Number.isFinite(n) ? Math.max(max, n) : max
  }, 0)
  const nextId =
    typeof source.nextId === 'number' && source.nextId > highest
      ? source.nextId
      : highest + 1
  return { tasks, labels, nextId }
}

export function cleanLinks(raw: unknown): TaskLink[] {
  const links: TaskLink[] = []
  for (const item of Array.isArray(raw) ? raw : []) {
    if (typeof item !== 'object' || item === null) continue
    const l = item as Record<string, unknown>
    const url = str(l.url).trim()
    if (url === '' || links.some(x => x.url === url)) continue
    const title = str(l.title).trim()
    links.push({
      kind: isLinkKind(l.kind) ? l.kind : 'other',
      url,
      ...(title === '' ? {} : { title }),
    })
  }
  return links
}

export const colorOf = (data: Data, name: string): string =>
  data.labels.find(l => l.name === name)?.color ?? GRAY

/** Resolves a color name from the palette, or a #rrggbb value; undefined if neither. */
export function resolveColor(input: string): string | undefined {
  const key = input.trim().toLowerCase()
  const named = PALETTE[key]
  if (named !== undefined) return named
  return /^#[0-9a-f]{6}$/i.test(key) ? key : undefined
}

/** Maps names onto existing labels (case-insensitive) and defines the new ones. */
function resolveLabels(
  data: Data,
  names: readonly string[],
): { data: Data; names: string[] } {
  let labels = data.labels
  const out: string[] = []
  for (const raw of names) {
    const name = raw.trim()
    if (name === '') continue
    const known = labels.find(l => l.name.toLowerCase() === name.toLowerCase())
    if (known) {
      if (!out.includes(known.name)) out.push(known.name)
      continue
    }
    const color =
      PALETTE[PALETTE_ORDER[labels.length % PALETTE_ORDER.length] ?? 'gray'] ??
      GRAY
    labels = [...labels, { name, color }]
    out.push(name)
  }
  return { data: { ...data, labels }, names: out }
}

export type Outcome<T> = ({ error?: undefined; data: Data } & T) | { error: string }

export type NewTask = {
  title: string
  description?: string
  labels?: string[]
  status?: Status
  links?: unknown
}

export type CreateInput = NewTask & {
  parent?: string
  subtasks?: NewTask[]
}

function makeTask(
  data: Data,
  input: NewTask,
  parentId: string | undefined,
  by: Actor,
): { data: Data; task: Task } {
  const resolved = resolveLabels(data, input.labels ?? [])
  const at = now()
  const task: Task = {
    id: `T-${data.nextId}`,
    title: input.title.trim(),
    description: input.description ?? '',
    status: input.status ?? 'created',
    parentId,
    labels: resolved.names,
    links: cleanLinks(input.links),
    note: '',
    history: [{ at, by, text: 'created' }],
    createdAt: at,
    updatedAt: at,
    ...(input.status === 'in_progress' ? { startedAt: at } : {}),
    ...(input.status === 'completed' ? { completedAt: at } : {}),
  }
  return {
    data: {
      ...resolved.data,
      tasks: [...resolved.data.tasks, task],
      nextId: data.nextId + 1,
    },
    task,
  }
}

export function createTasks(
  data: Data,
  input: CreateInput,
  by: Actor,
): Outcome<{ created: Task[] }> {
  if (input.title.trim() === '') return { error: 'title is required' }
  let parentId: string | undefined
  if (input.parent !== undefined && input.parent !== '') {
    const parent = data.tasks.find(t => t.id === input.parent)
    if (!parent) return { error: `parent ${input.parent} not found` }
    if (parent.parentId !== undefined) {
      return {
        error: `${parent.id} is itself a subtask; only two levels are allowed (epic → subtask)`,
      }
    }
    parentId = parent.id
  }
  const subtasks = input.subtasks ?? []
  if (parentId !== undefined && subtasks.length > 0) {
    return { error: 'subtasks can only be created under a top-level task' }
  }
  if (subtasks.some(s => s.title.trim() === '')) {
    return { error: 'every subtask needs a title' }
  }
  const first = makeTask(data, input, parentId, by)
  let next = first.data
  const created = [first.task]
  for (const sub of subtasks) {
    const made = makeTask(next, sub, first.task.id, by)
    next = made.data
    created.push(made.task)
  }
  return { data: next, created }
}

export type Patch = {
  status?: Status
  title?: string
  description?: string
  note?: string
  labels?: string[]
  addLinks?: unknown
}

export function updateTask(
  data: Data,
  id: string,
  patch: Patch,
  by: Actor,
): Outcome<{ task: Task; warnings: string[] }> {
  const old = data.tasks.find(t => t.id === id)
  if (!old) return { error: `task ${id} not found` }
  const changes: string[] = []
  const warnings: string[] = []
  let next = data
  const task: Task = { ...old }

  if (patch.title !== undefined && patch.title.trim() !== '') {
    if (patch.title.trim() !== task.title) changes.push('title updated')
    task.title = patch.title.trim()
  }
  if (patch.description !== undefined && patch.description !== task.description) {
    task.description = patch.description
    changes.push('description updated')
  }
  if (patch.note !== undefined && patch.note !== task.note) {
    task.note = patch.note
    changes.push(patch.note === '' ? 'note cleared' : `note: ${patch.note}`)
  }
  if (patch.status !== undefined && patch.status !== task.status) {
    changes.push(
      `${STATUS_TEXT[task.status]} → ${STATUS_TEXT[patch.status]}`,
    )
    task.status = patch.status
  }
  if (patch.labels !== undefined) {
    const resolved = resolveLabels(next, patch.labels)
    next = resolved.data
    if (resolved.names.join('\u0000') !== task.labels.join('\u0000')) {
      changes.push(`labels: ${resolved.names.join(', ') || '—'}`)
    }
    task.labels = resolved.names
  }
  if (patch.addLinks !== undefined) {
    const merged = cleanLinks([...task.links, ...asArray(patch.addLinks)])
    if (merged.length > task.links.length) {
      changes.push(`link added (${merged.length - task.links.length})`)
    }
    task.links = merged
  }

  if (changes.length === 0) {
    return { data, task: old, warnings: ['no change'] }
  }
  const at = now()
  task.updatedAt = at
  if (task.status !== old.status) {
    if (task.status === 'in_progress') task.startedAt ??= at
    if (task.status === 'completed') task.completedAt = at
    else delete task.completedAt
  }
  task.history = [
    ...task.history,
    ...changes.map(text => ({ at, by, text })),
  ].slice(-60)
  const tasks = next.tasks.map(t => (t.id === id ? task : t))
  next = { ...next, tasks }

  if (patch.status === 'completed' && task.parentId !== undefined) {
    const siblings = tasks.filter(t => t.parentId === task.parentId)
    if (siblings.every(t => t.status === 'completed' || t.status === 'cancelled')) {
      warnings.push(
        `all subtasks of ${task.parentId} are done; consider marking ${task.parentId} completed`,
      )
    }
  }
  if (patch.status === 'completed' && task.parentId === undefined) {
    const open = tasks.filter(
      t =>
        t.parentId === task.id &&
        t.status !== 'completed' &&
        t.status !== 'cancelled',
    )
    if (open.length > 0) {
      warnings.push(
        `${task.id} still has open subtasks: ${open.map(t => t.id).join(', ')}`,
      )
    }
  }
  return { data: next, task, warnings }
}

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [value]

export function setLabelColor(
  data: Data,
  name: string,
  color: string,
): Outcome<unknown> {
  const trimmed = name.trim()
  if (trimmed === '') return { error: 'name is required' }
  const hex = resolveColor(color)
  if (hex === undefined) {
    return {
      error: `unknown color "${color}"; use ${PALETTE_ORDER.join(', ')} or #rrggbb`,
    }
  }
  const known = data.labels.find(l => l.name.toLowerCase() === trimmed.toLowerCase())
  const labels = known
    ? data.labels.map(l => (l === known ? { ...l, color: hex } : l))
    : [...data.labels, { name: trimmed, color: hex }]
  return { data: { ...data, labels } }
}

export const childrenOf = (data: Data, id: string): Task[] =>
  data.tasks.filter(t => t.parentId === id)

export function progress(data: Data, id: string): { done: number; total: number } {
  const kids = childrenOf(data, id).filter(t => t.status !== 'cancelled')
  return {
    done: kids.filter(t => t.status === 'completed').length,
    total: kids.length,
  }
}

const matches = (t: Task, q: string): boolean =>
  [
    t.id,
    t.title,
    t.description,
    t.note,
    ...t.labels,
    ...t.links.flatMap(l => [l.url, l.title ?? '']),
  ]
    .join('\n')
    .toLowerCase()
    .includes(q)

export type Row = { task: Task; children: Task[]; hasChildren: boolean }

export function isFiltering(ui: UiState): boolean {
  return ui.query.trim() !== '' || ui.status !== 'all' || ui.label !== 'all'
}

/** Completed tasks are out of sight unless the filter asks for them. */
const isHidden = (t: Task, ui: UiState): boolean =>
  t.status === 'completed' && ui.status !== 'completed'

const MOVES = new Set(
  STATUSES.flatMap(a => STATUSES.map(b => `${STATUS_TEXT[a]} → ${STATUS_TEXT[b]}`)),
)

/** When the status last changed; undefined for a task that never moved. */
export const changedAt = (t: Task): string | undefined =>
  t.history.filter(x => MOVES.has(x.text)).at(-1)?.at

/** The tasks whose status changed last, newest first. */
export function recentTasks(data: Data, ui: UiState, most = 10): Task[] {
  return data.tasks
    .flatMap(task => {
      const at = changedAt(task)
      return at === undefined || isHidden(task, ui) ? [] : [{ task, at }]
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, most)
    .map(x => x.task)
}

const isShown = (t: Task, ui: UiState): boolean => {
  const q = ui.query.trim().toLowerCase()
  return (
    !isHidden(t, ui) &&
    (ui.status === 'all' || t.status === ui.status) &&
    (ui.label === 'all' || t.labels.includes(ui.label)) &&
    (q === '' || matches(t, q))
  )
}

/**
 * Every epic and subtask the search and filters let through, in one list; the
 * completed ones with the latest first.
 */
export function foundTasks(data: Data, ui: UiState): Task[] {
  const found = data.tasks.filter(t => isShown(t, ui))
  return ui.status === 'completed'
    ? found.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    : found
}

/** Top-level tasks with the subtasks to show under each, after search and filters. */
export function visibleRows(data: Data, ui: UiState): Row[] {
  const ok = (t: Task) => isShown(t, ui)
  const known = new Set(data.tasks.map(t => t.id))
  const rows: Row[] = []
  for (const top of data.tasks) {
    if (top.parentId !== undefined && known.has(top.parentId)) continue
    const kids = childrenOf(data, top.id)
    const shown = kids.filter(ok)
    if (ok(top) || shown.length > 0) {
      rows.push({ task: top, children: shown, hasChildren: kids.length > 0 })
    }
  }
  return rows
}

export function counts(data: Data): Record<Status, number> {
  const out: Record<Status, number> = {
    created: 0,
    in_progress: 0,
    blocked: 0,
    completed: 0,
    cancelled: 0,
  }
  for (const t of data.tasks) out[t.status] += 1
  return out
}

export function describeTask(t: Task): string {
  const parts = [`${t.id} [${t.status}] ${t.title}`]
  if (t.parentId !== undefined) parts.push(`(under ${t.parentId})`)
  if (t.labels.length > 0) parts.push(`labels: ${t.labels.join(', ')}`)
  return parts.join(' ')
}

export type ListFilter = {
  id?: string
  status?: Status
  label?: string
  query?: string
  parent?: string
}

/** Plain text for the model: one line per task, or the full record of one. */
export function listText(data: Data, f: ListFilter): string {
  if (f.id !== undefined && f.id !== '') {
    const t = data.tasks.find(x => x.id === f.id)
    if (!t) return `task ${f.id} not found`
    const lines = [describeTask(t)]
    if (t.description !== '') lines.push(`description: ${t.description}`)
    if (t.note !== '') lines.push(`note: ${t.note}`)
    lines.push(`created_at: ${t.createdAt}`, `updated_at: ${t.updatedAt}`)
    if (t.startedAt) lines.push(`started_at: ${t.startedAt}`)
    if (t.completedAt) lines.push(`completed_at: ${t.completedAt}`)
    for (const l of t.links) lines.push(`link [${l.kind}]: ${l.url}${l.title ? ` (${l.title})` : ''}`)
    for (const k of childrenOf(data, t.id)) lines.push(`  - ${describeTask(k)}`)
    return lines.join('\n')
  }
  const q = (f.query ?? '').trim().toLowerCase()
  const wanted = data.tasks.filter(
    t =>
      (f.status === undefined || t.status === f.status) &&
      (f.label === undefined ||
        t.labels.some(l => l.toLowerCase() === f.label?.toLowerCase())) &&
      (f.parent === undefined || t.parentId === f.parent) &&
      (q === '' || matches(t, q)),
  )
  if (wanted.length === 0) return 'no tasks'
  return wanted.map(describeTask).join('\n')
}
