// Shared task tools: definitions and a pure runner. Reference copy: plugins/shared/task-core (see scripts/check-shared.mjs).
import type { Data, Status } from './types.ts'
import { STATUSES, createTasks, isStatus, listText, setLabelColor, updateTask } from './model.ts'
import type { NewTask, Patch } from './model.ts'

export type ToolName = 'task_create' | 'task_update' | 'task_list' | 'task_label'

export type ToolDef = {
  name: ToolName
  title: string
  description: string
  readOnly: boolean
  inputSchema: Record<string, unknown>
}

/** What a tool did: the new data when it changed something, and the text for the model. An error leaves the data alone. */
export type ToolResult = { data?: Data; text: string; error?: string }

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined

function newTask(v: unknown): NewTask | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const o = v as Record<string, unknown>
  const title = text(o.title)
  if (title === undefined) return undefined
  return {
    title,
    description: text(o.description),
    labels: strings(o.labels),
    status: isStatus(o.status) ? o.status : undefined,
    links: o.links,
  }
}

const TASK_PROPS = {
  title: { type: 'string' },
  description: { type: 'string' },
  labels: { type: 'array', items: { type: 'string' } },
  status: { type: 'string', enum: [...STATUSES] },
  links: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['issue', 'pr', 'doc', 'other'] },
        url: { type: 'string' },
        title: { type: 'string' },
      },
      required: ['url'],
    },
  },
}

export const TOOLS: readonly ToolDef[] = [
  {
    name: 'task_create',
    title: 'Create task',
    readOnly: false,
    description:
      'Create a task, or an epic with subtasks in one call. A top-level task becomes an epic once it has subtasks. Only two levels exist: give `parent` (an existing top-level task id) to add one subtask, or `subtasks` to create several under the new task. Call this right after you produce a plan. Labels you name that do not exist are created with a color.',
    inputSchema: {
      type: 'object',
      properties: {
        ...TASK_PROPS,
        parent: { type: 'string', description: 'Id of a top-level task, e.g. T-3' },
        subtasks: {
          type: 'array',
          items: { type: 'object', properties: TASK_PROPS, required: ['title'] },
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'task_update',
    title: 'Update task',
    readOnly: false,
    description:
      'Update a task by id: status (created, in_progress, blocked, completed, cancelled), title, description, note (e.g. why blocked), labels (replaces the list) and add_links (issue/PR/doc URLs you actually have). Set in_progress when you start a task and completed when it is done.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: TASK_PROPS.status,
        title: TASK_PROPS.title,
        description: TASK_PROPS.description,
        note: { type: 'string' },
        labels: TASK_PROPS.labels,
        add_links: TASK_PROPS.links,
      },
      required: ['id'],
    },
  },
  {
    name: 'task_list',
    title: 'List tasks',
    readOnly: true,
    description:
      'List tasks (one line each), optionally filtered by status, label, parent or a search query; with `id` it returns the full record of one task.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: TASK_PROPS.status,
        label: { type: 'string' },
        parent: { type: 'string' },
        query: { type: 'string' },
      },
    },
  },
  {
    name: 'task_label',
    title: 'Set label color',
    readOnly: false,
    description:
      'Create a label or change its color. Color is one of red, orange, yellow, green, blue, purple, pink, gray, or #rrggbb.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, color: { type: 'string' } },
      required: ['name', 'color'],
    },
  },
]

export const isToolName = (name: unknown): name is ToolName =>
  TOOLS.some(tool => tool.name === name)

const fail = (error: string): ToolResult => ({ text: error, error })

/** Runs one tool on `data`. Pure: the caller stores `result.data` when it is set. */
export function runTool(data: Data, name: ToolName, raw: unknown, by: 'ai' | 'user' = 'ai'): ToolResult {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  switch (name) {
    case 'task_create': {
      const base = newTask(input)
      if (base === undefined) return fail('title is required')
      const subtasks = Array.isArray(input.subtasks)
        ? input.subtasks.flatMap(s => {
            const t = newTask(s)
            return t === undefined ? [] : [t]
          })
        : undefined
      const out = createTasks(data, { ...base, parent: text(input.parent), subtasks }, by)
      if (out.error !== undefined) return fail(out.error)
      return { data: out.data, text: `created ${out.created.length}: ${out.created.map(t => `${t.id} ${t.title}`).join('; ')}` }
    }
    case 'task_update': {
      const id = text(input.id)
      if (id === undefined) return fail('id is required')
      if (input.status !== undefined && !isStatus(input.status)) {
        return fail(`status must be one of ${STATUSES.join(', ')}`)
      }
      const patch: Patch = {
        status: input.status as Status | undefined,
        title: text(input.title),
        description: text(input.description),
        note: text(input.note),
        labels: strings(input.labels),
        addLinks: input.add_links,
      }
      const out = updateTask(data, id, patch, by)
      if (out.error !== undefined) return fail(out.error)
      const extra = out.warnings.length > 0 ? ` (${out.warnings.join('; ')})` : ''
      return { data: out.data, text: `${out.task.id} is now ${out.task.status}${extra}` }
    }
    case 'task_list':
      return {
        text: listText(data, {
          id: text(input.id),
          status: isStatus(input.status) ? input.status : undefined,
          label: text(input.label),
          parent: text(input.parent),
          query: text(input.query),
        }),
      }
    case 'task_label': {
      const out = setLabelColor(data, text(input.name) ?? '', text(input.color) ?? '')
      if (out.error !== undefined) return fail(out.error)
      return { data: out.data, text: `label ${text(input.name)} → ${text(input.color)}` }
    }
  }
}
