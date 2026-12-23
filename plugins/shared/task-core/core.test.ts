import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { emptyData } from './model.ts'
import { loadTasks, mutateTasks, tasksPath } from './store.ts'
import { TOOLS, runTool } from './tools.ts'

const project = (): string => mkdtempSync(join(tmpdir(), 'task-core-'))

test('the four tools are defined with schemas', () => {
  assert.deepEqual(TOOLS.map(t => t.name), ['task_create', 'task_update', 'task_list', 'task_label'])
  assert.ok(TOOLS.every(t => (t.inputSchema as { type: string }).type === 'object'))
})

test('an epic with subtasks is created, updated and listed', () => {
  const made = runTool(emptyData(), 'task_create', { title: 'Epic', subtasks: [{ title: 'one' }, { title: 'two' }] })
  assert.match(made.text, /created 3/)
  const moved = runTool(made.data!, 'task_update', { id: 'T-2', status: 'in_progress' })
  assert.equal(moved.text, 'T-2 is now in_progress')
  assert.match(runTool(moved.data!, 'task_list', { status: 'in_progress' }).text, /T-2 \[in_progress\] one/)
})

test('a bad call is an error and leaves the data alone', () => {
  const none = runTool(emptyData(), 'task_update', { id: 'T-9', status: 'done' })
  assert.match(none.error!, /status must be one of/)
  assert.equal(none.data, undefined)
  assert.match(runTool(emptyData(), 'task_create', {}).error!, /title is required/)
})

test('tasks are kept in .devkit/tasks.json and read back', async () => {
  const root = project()
  await mutateTasks(root, d => {
    const out = runTool(d, 'task_create', { title: 'Keep me' })
    return { data: out.data, value: out.text }
  })
  assert.ok(existsSync(tasksPath(root)))
  assert.equal(readFileSync(join(root, '.devkit/.gitignore'), 'utf8'), '*\n')
  assert.equal(loadTasks(root).tasks[0]?.title, 'Keep me')
})

test('the old .claude/tasks.json moves over once', () => {
  const root = project()
  mkdirSync(join(root, '.claude'))
  const old = runTool(emptyData(), 'task_create', { title: 'Old' }).data!
  writeFileSync(join(root, '.claude/tasks.json'), JSON.stringify(old))
  assert.equal(loadTasks(root).tasks[0]?.title, 'Old')
  assert.ok(!existsSync(join(root, '.claude/tasks.json')))
  assert.ok(existsSync(tasksPath(root)))
})

test('broken JSON is an error and the file is not overwritten', async () => {
  const root = project()
  mkdirSync(join(root, '.devkit'))
  writeFileSync(tasksPath(root), '{nope')
  await assert.rejects(mutateTasks(root, d => ({ data: d, value: 1 })), /not valid JSON/)
  assert.equal(readFileSync(tasksPath(root), 'utf8'), '{nope')
})

test('parallel writers do not lose tasks', async () => {
  const root = project()
  await Promise.all(
    [1, 2, 3, 4, 5].map(n =>
      mutateTasks(root, d => {
        const out = runTool(d, 'task_create', { title: `t${n}` })
        return { data: out.data, value: n }
      }),
    ),
  )
  assert.equal(loadTasks(root).tasks.length, 5)
})
