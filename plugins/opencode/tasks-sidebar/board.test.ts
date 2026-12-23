import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { readBoard } from "./board.ts"

const project = (data: object) => {
  const dir = mkdtempSync(join(tmpdir(), "ts-"))
  mkdirSync(join(dir, ".devkit"))
  writeFileSync(join(dir, ".devkit/tasks.json"), JSON.stringify(data))
  return dir
}
const task = (id: string, status: string, parentId?: string) => ({ id, title: `title ${id}`, status, parentId })

test("an empty project has an empty board", () => {
  const board = readBoard(mkdtempSync(join(tmpdir(), "ts-")))
  assert.deepEqual([board.open, board.done, board.total, board.percent], [0, 0, 0, 0])
})

test("an epic is counted through its subtasks, and open ones come first", () => {
  const board = readBoard(project({ tasks: [task("T-1", "in_progress"), task("T-2", "completed", "T-1"), task("T-3", "blocked", "T-1"), task("T-4", "created", "T-1"), task("T-5", "cancelled", "T-1")], nextId: 6 }))
  assert.deepEqual([board.open, board.done, board.total, board.percent], [2, 1, 3, 33])
  assert.deepEqual(board.preview.map(t => t.id), ["T-3", "T-4"])
})
