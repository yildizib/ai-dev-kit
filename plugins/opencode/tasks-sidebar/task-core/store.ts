// Shared task storage (Node): the tasks live in <project>/.devkit/tasks.json. Reference copy: plugins/shared/task-core (see scripts/check-shared.mjs).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import type { Data } from './types.ts'
import { emptyData, normalise } from './model.ts'

export const TASKS_FILE = '.devkit/tasks.json'
/** Where earlier versions of the Claude plugin kept the tasks. */
export const OLD_TASKS_FILE = '.claude/tasks.json'

/** The project root: the nearest folder upwards with .git or .devkit, else `start` itself. */
export function projectRoot(start: string): string {
  let dir = resolve(start)
  for (;;) {
    if (existsSync(join(dir, '.git')) || existsSync(join(dir, '.devkit'))) return dir
    const up = dirname(dir)
    if (up === dir) return resolve(start)
    dir = up
  }
}

export const tasksPath = (root: string): string => join(root, TASKS_FILE)

/** Moves the old Claude file to the new place, once. Returns true when it moved. */
export function migrateTasks(root: string): boolean {
  const next = tasksPath(root)
  const old = join(root, OLD_TASKS_FILE)
  if (existsSync(next) || !existsSync(old)) return false
  mkdirSync(dirname(next), { recursive: true })
  renameSync(old, next)
  return true
}

/** Reads the tasks of a project. A missing or empty file is an empty list; broken JSON is an error (never silently overwritten). */
export function loadTasks(root: string): Data {
  migrateTasks(root)
  const file = tasksPath(root)
  if (!existsSync(file)) return emptyData()
  const raw = readFileSync(file, 'utf8')
  if (raw.trim() === '') return emptyData()
  try {
    return normalise(JSON.parse(raw))
  } catch {
    throw new Error(`${TASKS_FILE} is not valid JSON; fix or remove it`)
  }
}

/** The folder ignores itself, so AI state never reaches git and the user's own .gitignore is left alone. */
export const SELF_IGNORE = '*\n'

function writeAtomic(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true })
  const ignore = join(dirname(file), '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, SELF_IGNORE)
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, content)
  renameSync(tmp, file)
}

// Two processes (Codex and OpenCode, say) may write one project: a short mkdir lock around read-change-write.
const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms))

async function withLock<T>(root: string, run: () => T): Promise<T> {
  const lock = `${tasksPath(root)}.lock`
  mkdirSync(dirname(lock), { recursive: true })
  for (let tries = 0; ; tries++) {
    try {
      mkdirSync(lock)
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      if (tries >= 100) rmSync(lock, { recursive: true, force: true }) // a lock left by a dead process (~2 s)
      else await sleep(20)
    }
  }
  try {
    return run()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

/** Read, change, write under the lock. `change` returns the new data, or undefined to leave the file alone. */
export async function mutateTasks<T>(
  root: string,
  change: (data: Data) => { data?: Data; value: T },
): Promise<T> {
  return withLock(root, () => {
    const out = change(loadTasks(root))
    if (out.data !== undefined) writeAtomic(tasksPath(root), `${JSON.stringify(out.data, null, 2)}\n`)
    return out.value
  })
}
