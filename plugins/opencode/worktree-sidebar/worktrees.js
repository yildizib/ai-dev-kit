import { readdir, readFile, realpath } from "node:fs/promises"
import { basename, isAbsolute, join, relative, sep } from "node:path"
import { git } from "./git-diff.js"

const inside = (root, path) => {
  const rel = relative(root, path)
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel))
}

export function parseWorktrees(output) {
  return output.split("\0\0").map(record => {
    const fields = record.split("\0")
    const path = fields.find(field => field.startsWith("worktree "))?.slice(9)
    const branch = fields.find(field => field.startsWith("branch refs/heads/"))?.slice(18)
    return path && { path, branch, detached: fields.includes("detached"), bare: fields.includes("bare") }
  }).filter(Boolean)
}

async function workDetails(path, branch) {
  // An ID in the checked-out branch is a hint, not sufficient evidence on its own.
  const ids = [...new Set((branch.match(/(?:^|[^a-z0-9])([a-z]+-\d+)(?=$|[^a-z0-9])/gi) ?? [])
    .map(value => value.replace(/^[^a-z0-9]+/i, "").toUpperCase()))]
  if (ids.length !== 1) return
  const id = ids[0]
  const base = join(path, "docs", "features")
  let entries
  try { entries = await readdir(base, { withFileTypes: true }) } catch { return }
  const matches = entries.filter(entry => entry.isDirectory() &&
    new RegExp(`^${id}(?:-|$)`, "i").test(entry.name))
  if (matches.length !== 1) return
  const folder = join(base, matches[0].name)
  let plan
  try { plan = await readFile(join(folder, "plan.md"), "utf8") } catch { return }
  const heading = plan.split(/\r?\n/, 1)[0].match(/^#\s+([A-Za-z]+-\d+)\s+[—–-]\s+(.+?)\s*$/)
  if (!heading || heading[1].toUpperCase() !== id) return
  let tasks = []
  try {
    const table = await readFile(join(folder, "tasks.md"), "utf8")
    const lines = table.split(/\r?\n/)
    const header = lines.findIndex(line => /^\|\s*ID\s*\|\s*Task\s*\|/i.test(line))
    if (header >= 0) {
      const columns = lines[header].split("|").slice(1, -1).map(s => s.trim().toLowerCase())
      const status = columns.indexOf("status")
      if (status >= 0) tasks = lines.slice(header + 2).filter(line => line.startsWith("|")).map(line => {
        const cells = line.split("|").slice(1, -1).map(s => s.trim())
        if (!/^T\d+$/i.test(cells[0]) || !/^(in progress|devam ediyor|devam eden)$/i.test(cells[status] ?? "")) return
        return `${id}/${cells[0]} · ${cells[1]}`
      }).filter(Boolean)
    }
  } catch {}
  return { id, title: heading[2], tasks }
}

export async function loadWorktrees(cwd, signal) {
  if (!cwd || !isAbsolute(cwd)) return []
  const options = { timeout: 5000, maxBuffer: 1024 * 1024 }
  const [worktreeList, baseRef] = await Promise.all([
    git(cwd, ["worktree", "list", "--porcelain", "-z"], signal, options),
    git(cwd, ["for-each-ref", "--format=%(refname)", "refs/heads/develop"], signal, options),
  ])
  const current = await realpath(cwd)
  const base = baseRef.trim() === "refs/heads/develop" ? "develop" : undefined
  const entries = await Promise.all(parseWorktrees(worktreeList).map(async item => {
    let path
    try { path = await realpath(item.path) } catch { return }
    const active = inside(path, current)
    if (item.bare || (!active && (item.detached || !item.branch))) return
    const details = item.branch ? await workDetails(item.path, item.branch) : undefined
    let commits = 0
    if (base && item.branch && item.branch !== base) {
      try {
        commits = Number((await git(path, ["rev-list", "--count", `refs/heads/${base}..HEAD`], signal, options)).trim())
      } catch (error) {
        // One worktree deleted during the refresh must not hide the others.
        if (await realpath(path).catch(() => undefined)) throw error
        return
      }
    }
    return { ...item, path, name: basename(item.path), current: active, details, base, commits }
  }))
  return entries.filter(Boolean).sort((a, b) => Number(b.current) - Number(a.current) || a.path.localeCompare(b.path))
}
