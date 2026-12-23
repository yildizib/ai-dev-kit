import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SERVER = join(import.meta.dirname, 'server.ts')
const rpc = (cwd: string, ...messages: object[]): Array<Record<string, any>> => {
  const run = spawnSync('node', [SERVER], {
    cwd,
    input: messages.map(m => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n',
    encoding: 'utf8',
  })
  return run.stdout.split('\n').filter(Boolean).map(l => JSON.parse(l))
}
const project = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'codex-tt-'))
  mkdirSync(join(dir, '.git'))
  return dir
}

test('it answers initialize and lists the four tools', () => {
  const [init, list] = rpc(project(), { id: 1, method: 'initialize', params: {} }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' })
  assert.equal(init?.result.serverInfo.name, 'task-tracker')
  assert.deepEqual(list?.result.tools.map((t: { name: string }) => t.name), ['task_create', 'task_update', 'task_list', 'task_label'])
})

test('a created task lands in .devkit/tasks.json of the project, even from a subfolder', () => {
  const dir = project()
  mkdirSync(join(dir, 'src/deep'), { recursive: true })
  const [made, listed] = rpc(join(dir, 'src/deep'),
    { id: 1, method: 'tools/call', params: { name: 'task_create', arguments: { title: 'Plan', subtasks: [{ title: 'a' }] } } },
    { id: 2, method: 'tools/call', params: { name: 'task_list', arguments: {} } })
  assert.match(made?.result.content[0].text, /created 2/)
  assert.match(listed?.result.content[0].text, /T-2 \[created\] a \(under T-1\)/)
  assert.ok(existsSync(join(dir, '.devkit/tasks.json')))
  assert.equal(JSON.parse(readFileSync(join(dir, '.devkit/tasks.json'), 'utf8')).tasks.length, 2)
})

test('a bad call is a tool error, not a crash; an unknown tool is a protocol error', () => {
  const [bad, unknown, after] = rpc(project(),
    { id: 1, method: 'tools/call', params: { name: 'task_update', arguments: { id: 'T-9', status: 'done' } } },
    { id: 2, method: 'tools/call', params: { name: 'nope' } },
    { id: 3, method: 'ping' })
  assert.equal(bad?.result.isError, true)
  assert.equal(unknown?.error.code, -32602)
  assert.deepEqual(after?.result, {})
})

test('it does not write into an installed plugin folder', () => {
  const home = mkdtempSync(join(tmpdir(), 'codex-tt-'))
  const plugin = join(home, '.devkit/plugins/codex/task-tracker')
  mkdirSync(plugin, { recursive: true })
  const [out] = rpc(plugin, { id: 1, method: 'tools/call', params: { name: 'task_create', arguments: { title: 'x' } } })
  assert.equal(out?.result.isError, true)
  assert.ok(!existsSync(join(home, '.devkit/tasks.json')))
})
