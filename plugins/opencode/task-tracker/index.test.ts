import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { callTool } from "./index.ts"

const project = () => {
  const dir = mkdtempSync(join(tmpdir(), "oc-tt-"))
  mkdirSync(join(dir, ".git"))
  mkdirSync(join(dir, "src"))
  return dir
}

test("a task created from a subfolder is kept at the project root", async () => {
  const dir = project()
  assert.match(await callTool(join(dir, "src"), "task_create", { title: "Plan", subtasks: [{ title: "a" }] }), /created 2/)
  assert.ok(existsSync(join(dir, ".devkit/tasks.json")))
  assert.match(await callTool(dir, "task_list", {}), /T-2 \[created\] a \(under T-1\)/)
})

test("a failed call throws and an unknown tool is refused", async () => {
  const dir = project()
  await assert.rejects(callTool(dir, "task_update", { id: "T-9", status: "done" }), /status must be one of/)
  await assert.rejects(callTool(dir, "nope", {}), /unknown tool/)
})
