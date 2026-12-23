// MCP server (stdio) for Codex: the task_* tools over .devkit/tasks.json of the project Codex runs in.
import { createInterface } from 'node:readline'

import { mutateTasks, projectRoot } from './task-core/store.ts'
import { TOOLS, isToolName, runTool } from './task-core/tools.ts'

const VERSION = '1.0.0'

/** True when `root` is inside an installed plugin folder: the tasks must never be written there. */
export const isPluginFolder = (root: string): boolean => /[\\/](\.codex[\\/]plugins|\.devkit[\\/]plugins)([\\/]|$)/.test(root)

type Request = { jsonrpc: '2.0'; id?: number | string; method: string; params?: Record<string, unknown> }

const reply = (id: Request['id'], result: unknown): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`)
}
const refuse = (id: Request['id'], code: number, message: string): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`)
}

export async function handle(req: Request, root: string): Promise<void> {
  if (req.id === undefined) return // a notification (initialized, cancelled): no answer
  switch (req.method) {
    case 'initialize':
      return reply(req.id, {
        protocolVersion: (req.params?.protocolVersion as string | undefined) ?? '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'task-tracker', version: VERSION },
      })
    case 'ping':
      return reply(req.id, {})
    case 'tools/list':
      return reply(req.id, {
        tools: TOOLS.map(t => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: t.readOnly },
        })),
      })
    case 'tools/call': {
      const name = req.params?.name
      if (!isToolName(name)) return refuse(req.id, -32602, `unknown tool ${String(name)}`)
      if (isPluginFolder(process.cwd())) {
        return reply(req.id, { content: [{ type: 'text', text: `task-tracker: the working folder is the plugin folder (${process.cwd()}); start Codex in your project` }], isError: true })
      }
      try {
        const out = await mutateTasks(root, data => {
          const result = runTool(data, name, req.params?.arguments, 'ai')
          return { data: result.data, value: result }
        })
        return reply(req.id, { content: [{ type: 'text', text: out.text }], isError: out.error !== undefined })
      } catch (err) {
        return reply(req.id, { content: [{ type: 'text', text: (err as Error).message }], isError: true })
      }
    }
    default:
      return refuse(req.id, -32601, `method not found: ${req.method}`)
  }
}

if (import.meta.main) {
  const root = projectRoot(process.cwd())
  const lines = createInterface({ input: process.stdin })
  let busy: Promise<void> = Promise.resolve()
  lines.on('line', line => {
    if (line.trim() === '') return
    let req: Request
    try {
      req = JSON.parse(line) as Request
    } catch {
      return refuse(undefined, -32700, 'parse error')
    }
    busy = busy.then(() => handle(req, root)).catch(() => undefined) // answers stay in order
  })
}
