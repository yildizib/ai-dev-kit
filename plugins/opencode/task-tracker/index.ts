import { Plugin } from "@opencode/plugin"
import { mutateTasks, projectRoot } from "./task-core/store.ts"
import { TOOLS, isToolName, runTool } from "./task-core/tools.ts"

/** Runs one task tool on the project's .devkit/tasks.json. A failed call throws, so the model sees an error. */
export async function callTool(directory: string, name: string, input: unknown): Promise<string> {
  if (!isToolName(name)) throw new Error(`unknown tool ${name}`)
  const result = await mutateTasks(projectRoot(directory), data => {
    const out = runTool(data, name, input, "ai")
    return { data: out.data, value: out }
  })
  if (result.error !== undefined) throw new Error(result.error)
  return result.text
}

export default Plugin.define({
  id: "local.task-tracker",
  async setup(ctx) {
    await ctx.tool.transform(editor => {
      for (const tool of TOOLS) {
        editor.add({
          name: tool.name,
          description: tool.description,
          input: tool.inputSchema as never,
          async execute(input) {
            return { content: await callTool(ctx.location.directory, tool.name, input) }
          },
        })
      }
    })
  },
})
