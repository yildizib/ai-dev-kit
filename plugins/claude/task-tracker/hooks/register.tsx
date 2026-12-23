import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Data, Status, Task, UiState } from './task-core/types.ts'
import {
  STATUSES,
  changedAt,
  colorOf,
  counts,
  emptyData,
  foundTasks,
  initialUi,
  isFiltering,
  isStatus,
  normalise,
  progress,
  recentTasks,
  updateTask,
  visibleRows,
} from './task-core/model.ts'
import { TOOLS, runTool } from './task-core/tools.ts'
import type { ToolName } from './task-core/tools.ts'
import { STAGE, chevron, mark, mix, pill, short, stamp, took } from './look'
import { setLang, t as tl } from './i18n'

const PLUGIN = 'task-tracker'
const PANE = 'tasks'
const FILE = '.devkit/tasks.json'
// Where earlier versions kept the tasks: moved to FILE on first read.
const OLD_FILE = '.claude/tasks.json'
const RECENT = 'recent'
const OTHER = 'other'
/** Most rows of Recent on the front page. */
const RECENT_MOST = 10
/** Body rows one line of a list takes, its divider and padding included. */
const LINE = 1.6

type D = Parameters<Hook<'session.start'>>[0]

// Change a tag when the fields of its value change: it declines what an
// earlier version stored, which outlives a reload.
const dataAtom = atom({ plugin: 'task-tracker', key: 'data' } as const, emptyData(), {
  shape: 'data-1',
})
const uiAtom = atom({ plugin: 'task-tracker', key: 'ui' } as const, initialUi(), {
  shape: 'ui-4',
})

const GUIDE = [
  'Task tracker (local, shown in the "Tasks" pane). Use the task_* tools of the task-tracker server:',
  '- After you write a plan, record it with task_create: one top-level task (epic) with `subtasks`. Only two levels exist (epic → subtask).',
  '- Keep the tracker true as you work: set a task to in_progress when you start it, completed when it is done, blocked (with a `note` saying why) when you are stuck.',
  '- Put issue and PR URLs you actually have (from `gh` output or the user) into links; never guess a URL.',
  '- Reuse existing labels (task_list shows them on tasks); write titles in the language the user uses.',
].join('\n')

// ---- persistence: .devkit/tasks.json is the truth, the atom is its mirror

// Each project has its own file, under its root: a shell `cd` moves the
// working directory, never the root.
const statusLabel = (status: Status): string => tl(`status.${status}` as const)
const fileOf = async ($: D): Promise<string> => `${await $.session.root()}/${FILE}`

const notFound = (err: unknown): boolean =>
  /ENOENT|no such file|not found/i.test(String((err as { message?: unknown })?.message ?? err))

async function readTasksFile($: D, path: string): Promise<string | undefined> {
  try {
    return await $.fs.read(path)
  } catch (err) {
    if (notFound(err)) return undefined
    throw err
  }
}

async function load($: D): Promise<Data> {
  const root = await $.session.root()
  let raw = await readTasksFile($, `${root}/${FILE}`)
  if (raw === undefined) {
    // First run after the move: take the old file over, then drop it.
    raw = await readTasksFile($, `${root}/${OLD_FILE}`)
    if (raw === undefined) return emptyData()
    await $.fs.write(`${root}/${FILE}`, raw)
    await $.fs.remove(`${root}/${OLD_FILE}`).catch(() => undefined)
  }
  if (raw.trim() === '') return emptyData()
  try {
    return normalise(JSON.parse(raw))
  } catch {
    throw new Error(`${FILE} is not valid JSON; fix or remove it`)
  }
}

async function sync($: D): Promise<Data> {
  const loaded = await load($)
  await update($, dataAtom, () => loaded)
  return loaded
}

type Outcome<T> = ({ error?: undefined; data: Data } & T) | { error: string }

let queue: Promise<unknown> = Promise.resolve()

function mutate<T>(
  $: D,
  change: (data: Data) => Outcome<T>,
): Promise<Outcome<T>> {
  const run = async (): Promise<Outcome<T>> => {
    const current = await load($)
    const out = change(current)
    if (out.error !== undefined) return out
    await $.fs.write(await fileOf($), `${JSON.stringify(out.data, null, 2)}\n`)
    // the folder ignores itself, so the tasks never reach git
    await $.fs.write(`${await $.session.root()}/.devkit/.gitignore`, '*\n', { ifVersion: 0 }).catch(() => undefined)
    await update($, dataAtom, () => out.data)
    return out
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}

const done = (message: string) => ({
  result: message,
  content: [{ type: 'text' as const, text: message }],
})

// A tool that changes tasks: the shared core decides, this writes the file and refreshes the pane.
async function change($: D, name: ToolName, e: unknown) {
  const out = await mutate<{ text: string }>($, d => {
    const result = runTool(d, name, e, 'ai')
    return result.error !== undefined ? { error: result.error } : { data: result.data ?? d, text: result.text }
  })
  if (out.error !== undefined) return { deny: out.error }
  return done(out.text)
}

export const register: Register = (on, options) => {
  setLang(options.lang)
  // ---- session start: command, tools, first load

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'board',
      description: tl('cmd.board'),
    })

    for (const tool of TOOLS) {
      await $.tool.register({
        name: tool.name,
        title: tool.title,
        isDeferred: false,
        ...(tool.readOnly ? { isReadOnly: true } : {}),
        description: tool.description,
        inputSchema: tool.inputSchema as never,
      })
    }

    try {
      const loaded = await sync($)
      if (loaded.tasks.length > 0) void $.ui.open({ id: PANE, title: tl('pane.title') })
    } catch (err) {
      $.ui.status(`task-tracker: ${String((err as Error).message)}`)
    }
    return next(e)
  })

  // Picks up a move to another project, and what another session of this one wrote.
  on('prompt.submit', async ($, e, next) => {
    await sync($).catch(() => undefined)
    return next(e)
  })

  on('command.run', { command: 'board' }, async $ => {
    const loaded = await sync($).catch(() => emptyData())
    await $.ui.open({ id: PANE, title: tl('pane.title') })
    const c = counts(loaded)
    return {
      text: tl('board.summary', { total: loaded.tasks.length, inProgress: c.in_progress, blocked: c.blocked, completed: c.completed }),
    }
  })

  // ---- the model's side: tools

  on('tool.run', { tool: 'mcp__task-tracker__task_create' }, async ($, e) => {
    const out = await change($, 'task_create', e)
    if (!('deny' in out)) void $.ui.open({ id: PANE, title: tl('pane.title') })
    return out
  })
  on('tool.run', { tool: 'mcp__task-tracker__task_update' }, ($, e) => change($, 'task_update', e))
  on('tool.run', { tool: 'mcp__task-tracker__task_label' }, ($, e) => change($, 'task_label', e))
  on('tool.run', { tool: 'mcp__task-tracker__task_list' }, async ($, e) => {
    const loaded = await sync($).catch((err: Error) => err)
    if (loaded instanceof Error) return { deny: loaded.message }
    return done(runTool(loaded, 'task_list', e).text)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const loaded = await read($, dataAtom)
    const open = loaded.tasks.filter(
      t => t.status !== 'completed' && t.status !== 'cancelled',
    )
    const lines = open
      .slice(0, 20)
      .map(t => `- ${t.id} [${t.status}] ${t.title}${t.parentId ? ` (under ${t.parentId})` : ''}`)
    const body =
      lines.length > 0
        ? `${GUIDE}\n\nOpen tasks:\n${lines.join('\n')}${open.length > 20 ? `\n… and ${open.length - 20} more (task_list)` : ''}`
        : GUIDE
    return {
      sections: [
        ...composed.sections,
        { id: `${PLUGIN}:guide`, text: body, scope: 'session' as const },
      ],
    }
  })

  // ---- the person's side: the pane

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Select, Link } = $.ui.resolve(e)
    // Only the desktop app draws vectors inside a Button; elsewhere words do.
    const Svg = e.surface === 'desktop' ? $.ui.resolve(e).Svg : undefined
    const d = await read($, dataAtom)
    const s = await read($, uiAtom)
    const now = Date.now()
    const project = (await $.session.root()).split(/[\\/]/).filter(Boolean).at(-1) ?? ''
    const thin = e.surface === 'terminal' ? 1 : 0.2

    // Columns join as the pane gets wider; the details always hold them all.
    const room = e.props.bodyColumns
    const has = {
      updated: room >= 48,
      labels: room >= 76,
      completed: room >= 92,
      created: room >= 106,
    }

    const patchUi = (p: Partial<UiState>) =>
      void update($, uiAtom, v => ({ ...v, ...p }))
    const setStatus = (id: string, status: Status) =>
      void mutate($, data => updateTask(data, id, { status }, 'user'))
    const goTo = (p: Partial<UiState>) => patchUi({ selected: '', pages: {}, ...p })

    const filtering = isFiltering(s)
    const rows = visibleRows(d, s)
    const epics = rows.filter(r => r.hasChildren)
    const singles = rows.filter(r => !r.hasChildren).map(r => r.task)
    const recent = recentTasks(d, s, RECENT_MOST)
    const c = counts(d)
    const live = d.tasks.length - c.cancelled
    const overall = live === 0 ? 0 : Math.round((c.completed / live) * 100)

    const badge = (label: string, fill: string, ink: string, ring = false) => {
      const drawn = pill(label, fill, ink, { ring })
      return Svg ? (
        <Svg source={drawn.source} alt={label} width={drawn.width} height={drawn.height} />
      ) : (
        <Text backgroundColor={fill} color={ink} underline={ring}>
          {` ${label} `}
        </Text>
      )
    }
    const stage = (status: Status) =>
      badge(statusLabel(status), STAGE[status].fill, STAGE[status].ink)
    const tag = (name: string) => {
      const color = colorOf(d, name)
      return badge(name, mix(color, '#ffffff', 0.76), mix(color, '#000000', 0.5))
    }
    const tags = (t: Task, most: number) => [
      ...t.labels.slice(0, most).map(tag),
      ...(t.labels.length > most ? [<Text dimColor>+{t.labels.length - most}</Text>] : []),
    ]

    const bar = (pct: number) => (
      <Box backgroundColor="promptBorder" height={thin} width="100%">
        <Box backgroundColor={STAGE.completed.dot} height={thin} width={`${pct}%`} />
      </Box>
    )
    const rule = () =>
      e.surface === 'terminal' ? null : (
        <Box backgroundColor="promptBorder" height={0.05} width="100%" />
      )

    const cell = (width: number, content: JSX.Element | JSX.Element[]) => (
      <Box width={width} flexShrink={0} flexDirection="row" alignItems="center" gap={0.5}>
        {content}
      </Box>
    )
    const when = (iso: string | undefined) => (
      <Text dimColor size="footnote" tabular>
        {short(iso, now)}
      </Text>
    )
    const heading = (label: string) => (
      <Text dimColor size="caption" weight="semibold">
        {label}
      </Text>
    )

    const columns = (
      stageCell: JSX.Element,
      labelCell: JSX.Element | JSX.Element[],
      time: (key: 'createdAt' | 'updatedAt' | 'completedAt') => JSX.Element,
    ) => [
      cell(13, stageCell),
      ...(has.labels ? [cell(24, labelCell)] : []),
      ...(has.created ? [cell(11, time('createdAt'))] : []),
      ...(has.updated ? [cell(11, time('updatedAt'))] : []),
      ...(has.completed ? [cell(11, time('completedAt'))] : []),
    ]
    const HEADINGS = { createdAt: tl('heading.created'), updatedAt: tl('heading.updated'), completedAt: tl('heading.completed') }
    const headings = (group: string) =>
      columns(heading(tl('heading.stage')), heading(tl('heading.labels')), key =>
        heading(group === RECENT && key === 'updatedAt' ? tl('heading.changed') : HEADINGS[key]),
      )

    const detail = (t: Task) => {
      const parent = d.tasks.find(x => x.id === t.parentId)
      const duration = took(t.startedAt, t.completedAt)
      const fact = (label: string, value: string) => (
        <Box flexDirection="column" width={22}>
          {heading(label)}
          <Text size="footnote" tabular>
            {value}
          </Text>
        </Box>
      )
      return (
        <Box
          key={`detail:${t.id}`}
          flexDirection="column"
          gap="md"
          borderStyle="round"
          borderColor={STAGE[t.status].dot}
          padding="md"
        >
          <Text weight="bold" size="heading">
            {t.title}
          </Text>
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Select
              key={`status:${t.id}`}
              label={tl('field.stage')}
              value={t.status}
              options={STATUSES.map(v => ({ value: v, label: statusLabel(v) }))}
              onSelect={v => {
                if (isStatus(v)) setStatus(t.id, v)
              }}
            />
            <Text dimColor tabular>
              {t.id}
            </Text>
          </Box>
          {t.description !== '' && <Text>{t.description}</Text>}
          {t.note !== '' && <Text color="warning">Note: {t.note}</Text>}
          {parent !== undefined && (
            <Box flexDirection="column">
              {heading(tl('heading.epic'))}
              <Button key="parent" plain onPress={() => goTo({ open: parent.id })}>
                {parent.title}
              </Button>
            </Box>
          )}
          <Box flexDirection="row" flexWrap="wrap" gap="md">
            {fact(tl('heading.created'), stamp(t.createdAt))}
            {t.startedAt !== undefined && fact(tl('heading.started'), stamp(t.startedAt))}
            {fact(tl('heading.updated'), stamp(t.updatedAt))}
            {t.completedAt !== undefined && fact(tl('heading.completed'), stamp(t.completedAt))}
            {duration !== undefined && fact(tl('heading.took'), duration)}
          </Box>
          {t.labels.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" gap="xs">
              {t.labels.map(tag)}
            </Box>
          )}
          {t.links.length > 0 && (
            <Box flexDirection="column" gap="xs">
              {heading(tl('heading.links'))}
              {t.links.map(l => (
                <Box flexDirection="row" gap="sm">
                  <Text dimColor>{l.kind === 'pr' ? 'PR' : l.kind}</Text>
                  <Link href={l.url} label={l.title ?? l.url} />
                </Box>
              ))}
            </Box>
          )}
          <Box flexDirection="column" gap="xs">
            {heading(tl('heading.activity'))}
            {t.history
              .slice(-5)
              .reverse()
              .map(entry => (
                <Text dimColor size="footnote">
                  {stamp(entry.at)} · {entry.by === 'ai' ? tl('actor.ai') : tl('actor.you')} · {entry.text}
                </Text>
              ))}
          </Box>
        </Box>
      )
    }

    const line = (group: string, t: Task) => {
      const place = `${group}:${t.id}`
      const isOver = t.status === 'completed' || t.status === 'cancelled'
      const reopen: Status = t.startedAt === undefined ? 'created' : 'in_progress'
      const drawn = mark(t.status)
      return (
        <Box key={`row:${place}`} flexDirection="column">
          {rule()}
          <Box flexDirection="row" alignItems="center" gap="sm" paddingY={0.15}>
            <Button
              key={`mark:${place}`}
              plain
              label={t.status === 'completed' ? tl('action.reopen', { id: t.id }) : tl('action.complete', { id: t.id })}
              onPress={() => setStatus(t.id, t.status === 'completed' ? reopen : 'completed')}
            >
              {Svg ? (
                <Svg
                  source={drawn.source}
                  alt={statusLabel(t.status)}
                  width={drawn.width}
                  height={drawn.height}
                />
              ) : (
                <Text color={STAGE[t.status].dot}>{t.status === 'completed' ? '✓' : '○'}</Text>
              )}
            </Button>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Button key={`open:${place}`} plain onPress={() => patchUi({ selected: t.id })}>
                <Text
                  dimColor={isOver}
                  strikethrough={t.status === 'cancelled'}
                >
                  {t.title}
                </Text>
              </Button>
            </Box>
            {columns(stage(t.status), tags(t, 2), key =>
              when(group === RECENT && key === 'updatedAt' ? changedAt(t) : t[key]),
            )}
          </Box>
        </Box>
      )
    }

    // The desktop pulls a scrolled pane back to where it was each time it is
    // drawn again, and a scroll is one of those times. So nothing here needs to
    // scroll: each list is cut to the rows the pane has and turned in pages.
    const body = e.props.scroll.bodyRows > 0 ? e.props.scroll.bodyRows : 40
    const fit = (free: number, least: number) => Math.max(least, Math.floor(free / LINE))

    const paged = <T,>(group: string, list: T[], size: number) => {
      const last = Math.max(0, Math.ceil(list.length / size) - 1)
      const page = Math.min(s.pages[group] ?? 0, last)
      const turn = (to: number) => patchUi({ pages: { ...s.pages, [group]: to } })
      const from = page * size
      return {
        shown: list.slice(from, from + size),
        pager:
          last === 0 ? null : (
            <Box flexDirection="row" alignItems="center" justifyContent="flex-end" gap="sm">
              <Text dimColor size="footnote" tabular>
                {from + 1}–{Math.min(from + size, list.length)} of {list.length}
              </Text>
              <Button
                key={`prev:${group}`}
                plain
                dimColor={page === 0}
                onPress={() => turn(Math.max(0, page - 1))}
              >
                {tl('nav.previous')}
              </Button>
              <Button
                key={`next:${group}`}
                plain
                dimColor={page === last}
                onPress={() => turn(Math.min(last, page + 1))}
              >
                {tl('nav.next')}
              </Button>
            </Box>
          ),
      }
    }

    const card = (
      group: string,
      title: string,
      tail: JSX.Element | null,
      lines: (JSX.Element | null)[],
      pager: JSX.Element | null,
    ) => (
      <Box
        key={`card:${group}`}
        flexDirection="column"
        borderStyle="round"
        borderColor="promptBorder"
        paddingX="md"
        paddingY="xs"
      >
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text weight="bold" size="heading" wrap="truncate-end">
              {title}
            </Text>
          </Box>
          {tail}
        </Box>
        {lines}
        {pager}
      </Box>
    )
    const taskCard = (group: string, title: string, list: Task[], size: number) => {
      const { shown, pager } = paged(group, list, size)
      return card(
        group,
        title,
        shown.length === 0 ? null : (
          <Box flexDirection="row" gap="sm">
            {headings(group)}
          </Box>
        ),
        shown.map(t => line(group, t)),
        pager,
      )
    }

    const entry = (id: string, title: string, done: number, total: number) => {
      const pct = total === 0 ? 0 : Math.round((done / total) * 100)
      return (
        <Box key={`entry:${id}`} flexDirection="column">
          {rule()}
          <Box flexDirection="row" alignItems="center" gap="sm" paddingY={0.15}>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Button key={`epic:${id}`} plain onPress={() => goTo({ open: id })}>
                <Text weight="semibold">{title}</Text>
              </Button>
            </Box>
            <Box width={12} flexShrink={0}>
              {bar(pct)}
            </Box>
            <Box width={7} flexShrink={0} justifyContent="flex-end">
              <Text dimColor size="footnote" tabular>
                {done}/{total}
              </Text>
            </Box>
            {Svg ? (
              <Svg source={chevron.source} alt="" width={chevron.width} height={chevron.height} />
            ) : (
              <Text dimColor>›</Text>
            )}
          </Box>
        </Box>
      )
    }

    const summary = (
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
        <Box flexDirection="column" flexShrink={1} minWidth={0}>
          <Text weight="bold" size="title">
            {tl('pane.title')}
          </Text>
          <Text dimColor size="footnote" tabular wrap="truncate-end">
            {tl('summary.progress', { project, completed: c.completed, live, percent: overall })}
          </Text>
        </Box>
        <Box flexDirection="row" flexShrink={0} gap="sm">
          {(c.completed > 0 || s.status === 'completed') && (
            <Button
              key="completed"
              plain
              onPress={() => goTo({ status: s.status === 'completed' ? 'all' : 'completed' })}
            >
              {s.status === 'completed' ? tl('button.showOpen') : tl('button.showCompleted', { count: c.completed })}
            </Button>
          )}
          <Button key="refresh" plain onPress={() => void sync($)}>
            {tl('button.refresh')}
          </Button>
        </Box>
      </Box>
    )
    const back = (label: string, to: Partial<UiState>) => (
      <Box flexDirection="row">
        <Button key="back" onPress={() => patchUi(to)}>
          {`‹ ${label}`}
        </Button>
      </Box>
    )

    // One task fills the pane.
    const chosen = d.tasks.find(t => t.id === s.selected)
    const opened = d.tasks.find(t => t.id === s.open)
    if (chosen) {
      const from = filtering ? tl('nav.results') : (opened?.title ?? (s.open === OTHER ? tl('nav.otherTasks') : tl('pane.title')))
      return (
        <Box flexDirection="column" gap="sm">
          {back(from, { selected: '' })}
          {detail(chosen)}
        </Box>
      )
    }

    // One epic, or the tasks outside any, fills the pane.
    if (!filtering && (opened !== undefined || s.open === OTHER)) {
      const list = opened
        ? (rows.find(r => r.task.id === opened.id)?.children ?? [])
        : singles
      const p = opened ? progress(d, opened.id) : undefined
      return (
        <Box flexDirection="column" gap="sm">
          {summary}
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            {back(tl('nav.allEpics'), { open: '', pages: {} })}
            {opened && (
              <Button
                key="epic-details"
                plain
                onPress={() => patchUi({ selected: opened.id })}
              >
                {tl('nav.epicDetails')}
              </Button>
            )}
          </Box>
          {p && p.total > 0 && bar(Math.round((p.done / p.total) * 100))}
          {taskCard(s.open, opened?.title ?? tl('nav.otherTasks'), list, fit(body - 13, 4))}
          {list.length === 0 && <Text dimColor>{tl('empty.openAllDone')}</Text>}
        </Box>
      )
    }

    const filters = (
      <Box flexDirection="column" gap="sm">
        <Input
          key="q"
          placeholder={tl('search.placeholder')}
          value={s.query}
          submitLabel="search"
          onInput={v => patchUi({ query: v, pages: {} })}
          onSubmit={v => patchUi({ query: v, pages: {} })}
        />
        <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
          {STATUSES.filter(v => c[v] > 0 || s.status === v).map(v => (
            <Button
              key={`stage:${v}`}
              plain
              label={`${statusLabel(v)} ${c[v]}`}
              onPress={() => patchUi({ status: s.status === v ? 'all' : v, pages: {} })}
            >
              {badge(`${statusLabel(v)} ${c[v]}`, STAGE[v].fill, STAGE[v].ink, s.status === v)}
            </Button>
          ))}
          <Select
            key="f-label"
            label={tl('field.label')}
            value={s.label}
            options={[
              { value: 'all', label: tl('filter.all') },
              ...d.labels.map(l => ({ value: l.name, label: l.name })),
            ]}
            onSelect={v => patchUi({ label: v, pages: {} })}
          />
          {filtering && (
            <Button
              key="clear"
              plain
              onPress={() => goTo({ query: '', status: 'all', label: 'all' })}
            >
              {tl('filter.clear')}
            </Button>
          )}
        </Box>
      </Box>
    )

    if (filtering) {
      const found = foundTasks(d, s)
      return (
        <Box flexDirection="column" gap="sm">
          {summary}
          {filters}
          {found.length === 0 ? (
            <Text dimColor>{tl('empty.noMatch')}</Text>
          ) : (
            taskCard('found', s.status === 'completed' ? tl('group.completed') : tl('nav.results'), found, fit(body - 15, 4))
          )}
        </Box>
      )
    }

    // The front page: Recent, then the epics, sharing the rows there are.
    const parents = new Set(d.tasks.map(t => t.parentId))
    const loose = d.tasks.filter(
      t => t.parentId === undefined && !parents.has(t.id) && t.status !== 'cancelled',
    )
    const looseDone = loose.filter(t => t.status === 'completed').length
    const entries = [
      ...epics.map(r => {
        const p = progress(d, r.task.id)
        return { id: r.task.id, title: r.task.title, done: p.done, total: p.total }
      }),
      ...(singles.length > 0
        ? [{ id: OTHER, title: tl('nav.otherTasks'), done: looseDone, total: loose.length }]
        : []),
    ]
    const free = fit(body - 17, 6)
    const epicLines = Math.min(entries.length, Math.max(3, Math.floor(free * 0.4)))
    const recentLines = Math.min(RECENT_MOST, Math.max(3, free - epicLines))
    const list = paged('epics', entries, Math.max(1, epicLines))
    return (
      <Box flexDirection="column" gap="sm">
        {summary}
        {filters}
        {recent.length > 0 && taskCard(RECENT, tl('group.recent'), recent, recentLines)}
        {entries.length > 0 &&
          card(
            'epics',
            tl('group.epics'),
            null,
            list.shown.map(x => entry(x.id, x.title, x.done, x.total)),
            list.pager,
          )}
        {entries.length === 0 && (
          <Text dimColor>
            {d.tasks.length === 0
              ? tl('empty.none')
              : tl('empty.allDone')}
          </Text>
        )}
      </Box>
    )
  })

  // One quiet row above the prompt: what is being worked on, and the way in.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const d = await read($, dataAtom)
    if (e.props.hasSurvey || d.tasks.length === 0) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const c = counts(d)
    const epics = new Set(d.tasks.map(t => t.parentId))
    const current = d.tasks
      .filter(t => t.status === 'in_progress' && !epics.has(t.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    return (
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Button
          key="open-board"
          onPress={() => void $.ui.open({ id: PANE, title: tl('pane.title') })}
        >
          {tl('button.board', { done: c.completed, total: d.tasks.length - c.cancelled })}
        </Button>
        {c.blocked > 0 && <Text color="error">{tl('badge.blocked', { count: c.blocked })}</Text>}
        {current && (
          <Text dimColor wrap="truncate-end">
            {current.title}
          </Text>
        )}
      </Box>
    )
  })
}
