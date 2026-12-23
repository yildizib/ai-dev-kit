import { expect, test } from 'claude-code/testing'

const boardText = async ($: Parameters<Parameters<typeof test>[1]>[0], on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const out = await $.command.run({ command: 'board', args: '' } as never)
  return String((out as { text?: string }).text)
}

test('the board command answers in English by default', async ($, on) => {
  expect(await boardText($, on)).toBe('Tasks: 0 (in progress 0, blocked 0, completed 0)')
})

test('the board command answers in Turkish with the lang option', { options: { lang: 'tr' } }, async ($, on) => {
  expect(await boardText($, on)).toBe('Görevler: 0 (devam eden 0, engelli 0, tamamlanan 0)')
})

test('an unknown language falls back to English', { options: { lang: 'xx' } }, async ($, on) => {
  expect(await boardText($, on)).toBe('Tasks: 0 (in progress 0, blocked 0, completed 0)')
})

// A fake project folder holding .devkit/tasks.json. (The test host cannot make a read fail, so the move of the old
// .claude/tasks.json is covered by the shared core test, which uses real files.)
const project = (on: Parameters<Parameters<typeof test>[1]>[1], file: { text: string }) => {
  on('session.root', () => ({ value: '/proj' }))
  on('fs.read', () => ({ value: file.text }))
  on('fs.write', (_, e) => {
    const { path, text } = e as { path: string; text: string }
    if (path.endsWith('tasks.json')) file.text = text
    return { value: { isSet: true, version: 1 } }
  })
  on('tool.register', (_, e) => ({ value: { tool: (e as { name: string }).name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('command.register', () => ({ value: { command: 'board' } }))
}

test('the task tools read and write .devkit/tasks.json', async ($, on) => {
  const file = { text: '{"tasks":[],"labels":[],"nextId":1}' }
  project(on, file)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  const made = await $.tool.call({ tool: 'mcp__task-tracker__task_create', title: 'Plan', subtasks: [{ title: 'a' }] } as never)
  expect(JSON.stringify(made)).toContain('created 2')
  expect(JSON.parse(file.text).tasks.length).toBe(2)
  const listed = await $.tool.call({ tool: 'mcp__task-tracker__task_list' } as never)
  expect(JSON.stringify(listed)).toContain('T-2 [created] a (under T-1)')
})
