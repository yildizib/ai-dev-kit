import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { link, lstat, mkdir, open, readFile, readdir, realpath, stat, unlink } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path"
import { promisify } from "node:util"
import { resolveTool } from "./devkit-env.js"
import { t } from "./i18n.js"

const run = promisify(execFile)
const mirrorPath = ".engineering-skills-lab/beads-mirror/local"

function missing(error) {
  return error.code === "ENOENT" || error.code === "ENOTDIR"
}

function inside(path, parent) {
  const suffix = relative(parent, path)
  return suffix !== "" && suffix !== ".." && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix)
}

function localEnv() {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(BEADS_|BD_|DOLT_|GIT_)/.test(key)) delete env[key]
  }
  return env
}

async function git(cwd, signal, ...args) {
  const { stdout } = await run("git", args, { cwd, signal, env: { ...localEnv(), LC_ALL: "C" }, timeout: 3000 })
  return stdout
}

async function gitPaths(directory, signal) {
  const outputs = await Promise.all(["--git-common-dir", "--show-toplevel"].map(option =>
    git(directory, signal, "rev-parse", "--path-format=absolute", option)
  ))
  return Promise.all(outputs.map(path => realpath(path.replace(/\n$/, ""))))
}

async function project(directory, signal) {
  if (!directory || !isAbsolute(directory)) return
  try {
    const [common, top] = await gitPaths(directory, signal)
    if (common === join(top, ".git")) return { root: top, top }

    // Git lists the primary worktree first, even when invoked in a linked worktree.
    const [primary] = (await git(top, signal, "worktree", "list", "--porcelain", "-z")).split("\0")
    const root = await realpath(primary.slice("worktree ".length))
    const [rootCommon, rootTop] = await gitPaths(root, signal)
    if (rootCommon === common && rootTop === root) return { root, top }
  } catch (error) {
    if (error.code === 128 && /not a git repository/i.test(error.stderr ?? "")) {
      const root = await realpath(directory)
      return { root, top: root, standalone: true }
    }
    if (!missing(error) && error.code !== 128) throw error
  }
}

function bdPath() {
  try {
    return resolveTool("bd")
  } catch (error) {
    if (error.code === "ERR_TOOL_NOT_FOUND") throw new Error(t("error.bdMissing"))
    throw error
  }
}
async function bd(cwd, signal, ...args) {
  const { stdout } = await run(bdPath(), ["--sandbox", "--readonly", "-C", cwd, "--json", ...args], {
    cwd, signal, env: localEnv(), timeout: 8000, maxBuffer: 16 * 1024 * 1024,
  })
  return JSON.parse(stdout) ?? []
}

async function ownsMirror(root, directory) {
  const markers = await readdir(directory, { withFileTypes: true })
  for (const entry of markers) {
    if (!entry.isFile() || !/-mirror\.txt$/i.test(entry.name)) continue
    const marker = await readFile(join(directory, entry.name), "utf8")
    const source = marker.match(/^[^\r\n]+ project-local task mirror\. Source of truth: ([^\r\n]+?)\.(?=\s|$)/m)?.[1]
    if (source && isAbsolute(source) && inside(source, root)) return true
  }
  return false
}

async function validateSource(root, directory, signal) {
  const mirror = directory === join(root, mirrorPath)
  if (directory !== root && !mirror) return
  const beads = join(directory, ".beads")
  try {
    if (await realpath(beads) !== beads) return
    if (mirror && !await ownsMirror(root, directory)) return
    // `bd where` can report a path, and `bd list` an empty array, for an
    // incomplete store. Require the project-local metadata and the reported database.
    const metadata = join(beads, "metadata.json")
    if (await realpath(metadata) !== metadata || !(await stat(metadata)).isFile()) return
    const settings = JSON.parse(await readFile(metadata, "utf8"))
    if (mirror && settings?.dolt_mode !== "embedded") return
    const where = await bd(directory, signal, "where")
    const database = where.database_path
    if (!where.prefix || where.path !== beads || typeof database !== "string" ||
        !isAbsolute(database) || !inside(database, beads) || await realpath(database) !== database) return
    if (settings?.dolt_mode === "embedded") {
      if (typeof settings.dolt_database !== "string" || !/^[\w-]+$/.test(settings.dolt_database)) return
      const state = join(database, settings.dolt_database, ".dolt", "repo_state.json")
      if (await realpath(state) !== state || !(await stat(state)).isFile()) return
    }
    const info = await bd(directory, signal, "info")
    if (info.mode !== "direct" || info.database_path !== database || !Number.isInteger(info.issue_count)) return
    return { version: 1, root, directory, database, projectName: basename(root) }
  } catch (error) {
    signal?.throwIfAborted()
    if (!missing(error) && typeof error.code !== "number" && !(error instanceof SyntaxError)) throw error
  }
}

async function canonicalPath(path) {
  try {
    return await realpath(path)
  } catch (error) {
    if (!missing(error) || dirname(path) === path) throw error
    return join(await canonicalPath(dirname(path)), basename(path))
  }
}

async function checkConfigDirectory(directory) {
  try {
    const info = await lstat(directory)
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) {
      throw new Error("Beads sidebar configuration directory must be private")
    }
    return true
  } catch (error) {
    if (error.code !== "ENOENT") throw error
    return false
  }
}

async function readConfig(root, path, signal) {
  if (!await checkConfigDirectory(dirname(path))) return
  let file
  try {
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (error) {
    if (error.code === "ENOENT") return
    throw error
  }
  let saved
  try {
    if (!(await file.stat()).isFile()) throw new Error("Invalid Beads sidebar configuration file")
    saved = JSON.parse(await file.readFile("utf8"))
  } finally {
    await file.close()
  }
  const source = saved?.version === 1 && saved.root === root && await validateSource(root, saved.directory, signal)
  if (!source || source.database !== saved.database) throw new Error("Invalid Beads sidebar source configuration")
  return source
}

async function syncDirectory(path) {
  const directory = await open(path, "r")
  try {
    await directory.sync()
  } finally {
    await directory.close()
  }
}

async function publishConfig(path, source, signal) {
  const directory = dirname(path)
  const created = await mkdir(directory, { recursive: true, mode: 0o700 })
  await checkConfigDirectory(directory)
  if (created) {
    for (let parent = dirname(directory); ; parent = dirname(parent)) {
      await syncDirectory(parent)
      if (parent === dirname(created)) break
    }
  }

  // Link a complete, synced file into place without replacing another session's choice.
  const temp = join(directory, `.${randomUUID()}.tmp`)
  const file = await open(temp, "wx", 0o600)
  try {
    try {
      await file.writeFile(`${JSON.stringify(source, null, 2)}\n`)
      await file.sync()
    } finally {
      await file.close()
    }
    signal?.throwIfAborted()
    try {
      await link(temp, path)
    } catch (error) {
      if (error.code !== "EEXIST") throw error
      return await readConfig(source.root, path, signal)
    }
    await syncDirectory(directory)
    return source
  } finally {
    await unlink(temp)
  }
}

export async function workspace(directory, signal) {
  const location = await project(directory, signal)
  if (!location) return
  const { root, top } = location
  const xdg = process.env.XDG_CONFIG_HOME
  const base = xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".config")
  const configDirectory = join(await canonicalPath(join(base, "opencode", "sidebar-data", "beads-sidebar")), "sources")
  if ([root, top].some(parent => configDirectory === parent || inside(configDirectory, parent))) {
    throw new Error("Beads sidebar configuration must be outside the project")
  }
  const key = createHash("sha256").update(root).digest("hex")
  const config = join(configDirectory, `${key}.json`)
  const saved = await readConfig(root, config, signal)
  if (saved) return saved

  const source = await validateSource(root, root, signal) ??
    await validateSource(root, join(root, mirrorPath), signal)
  if (source) return publishConfig(config, source, signal)
}

export async function activationTarget(directory, signal) {
  const location = await project(directory, signal)
  if (!location) return
  const { root } = location
  for (const base of [root, join(root, mirrorPath)]) {
    try {
      await lstat(join(base, ".beads"))
      return { root, name: basename(root), existing: true }
    } catch (error) {
      if (!missing(error)) throw error
    }
  }
  return { root, name: basename(root), existing: false, standalone: location.standalone }
}

export async function enableBeads(directory, expectedRoot, signal) {
  const target = await activationTarget(directory, signal)
  if (!target || target.root !== expectedRoot) throw new Error(t("error.projectChanged"))
  if (target.existing || await workspace(directory, signal)) return
  const prefix = target.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "bd"
  await run(bdPath(), [
    "init", "--non-interactive", "--init-if-missing", "--skip-hooks", "--skip-agents", "--prefix", prefix,
  ], { cwd: target.root, env: localEnv(), signal, timeout: 60000 })
}

const states = {
  in_progress: ["[o]", "#facc15"],
  ready: ["[ ]", null],
  waiting: ["[ ]", "#94a3b8"],
  blocked: ["[!]", "#fb923c"],
  failed: ["[!]", "#f87171"],
  other: ["[-]", "#94a3b8"],
  cancelled: ["[X]", "#f87171"],
  done: ["[√]", "#4ade80"],
}
/** Display name of a category id in the active language. */
export const stateLabel = category => t(`state.${category}`)

function categoryOf(issue, blocked, ready) {
  if (["failed", "fail", "error"].includes(issue.status)) return "failed"
  if (["cancelled", "canceled"].includes(issue.status)) return "cancelled"
  if (issue.status === "closed") {
    if (/^(?:fail(?:ed)?|error|hata)(?:$|[\s:.,-])/i.test(issue.close_reason?.trim())) return "failed"
    return /^(?:[iİ]ptal|cancel(?:led|ed)?)(?:$|[\s:.,-])/iu.test(issue.close_reason?.trim())
      ? "cancelled" : "done"
  }
  if (issue.status === "blocked") return "blocked"
  if (issue.status === "in_progress") return "in_progress"
  if (issue.status === "open" && blocked.has(issue.id)) return "waiting"
  return ready.has(issue.id) ? "ready" : "other"
}

export async function loadDetails(directory, issue, signal) {
  const source = await workspace(directory, signal)
  if (!source) throw new Error(t("error.noSource"))
  const [item] = await bd(source.directory, signal, "show", issue.id)
  if (!item) throw new Error(t("error.noTask"))
  return [
    item.title,
    `${stateLabel(issue.category)} · P${item.priority} · ${item.issue_type}`,
    item.assignee && t("detail.assignee", { value: item.assignee }),
    issue.blockers.length > 0 && t("detail.blockedBy", { value: issue.blockers.join(", ") }),
    `\n${item.description?.trim() || t("detail.noDescription")}`,
    item.notes && `\n${t("detail.notes", { value: item.notes })}`,
    item.close_reason && `\n${t("detail.closeReason", { value: item.close_reason })}`,
  ].filter(Boolean).join("\n")
}

function activityTime(issue, category, previous, observed) {
  const created = Date.parse(issue.created_at) || 0
  const updated = Date.parse(issue.updated_at) || created
  if (previous?.status === issue.status && previous.category === category &&
      Number.isFinite(previous.activity)) {
    return previous.activity
  }
  const transition = typeof previous?.status === "string" && states[previous.category] &&
    (previous.status !== issue.status || previous.category !== category)
  if (transition) {
    const priorUpdate = Date.parse(previous.updated_at)
    const nextUpdate = Date.parse(issue.updated_at)
    // A dependency-only or same-clock transition has no reliable native event time.
    if (!Number.isFinite(nextUpdate) || !Number.isFinite(priorUpdate) || nextUpdate <= priorUpdate ||
        (Number.isFinite(previous.activity) && nextUpdate <= previous.activity)) return observed
    if (issue.status === "closed") {
      const closed = Date.parse(issue.closed_at)
      if (Number.isFinite(closed) && closed > priorUpdate) return closed
    }
    return nextUpdate
  }
  if (issue.status === "open") return created
  if (issue.status === "closed") return Date.parse(issue.closed_at) || updated
  // Beads keeps the first started_at when a blocked task resumes.
  if (issue.status === "in_progress") return Math.max(Date.parse(issue.started_at) || 0, updated)
  return updated
}

export function orderIssues(issues, blocked, ready, previous = []) {
  const last = new Map(previous.map(item => [item.id, item]))
  // Share one observation time across the batch; do not invent an order within it.
  const observed = previous.reduce((time, item) =>
    Number.isFinite(item.activity) ? Math.max(time, item.activity + 1) : time, Date.now())
  return issues.map(issue => {
    const prior = last.get(issue.id)
    const nextUpdate = Date.parse(issue.updated_at)
    const priorUpdate = Date.parse(prior?.updated_at)
    // A strictly older issue snapshot must not undo an observed transition.
    if (prior && Number.isFinite(prior.activity) && states[prior.category] &&
        Number.isFinite(nextUpdate) && Number.isFinite(priorUpdate) && nextUpdate < priorUpdate) return prior
    const category = categoryOf(issue, blocked, ready)
    const [mark, color] = states[category]
    const activity = activityTime(issue, category, prior, observed)
    const planned = ["waiting", "ready", "other"].includes(category)
    const worked = !planned && category !== "cancelled"
    return { ...issue, category, mark, color, activity, worked, blockers: blocked.get(issue.id) ?? [] }
  }).sort((a, b) =>
    b.activity - a.activity || a.priority - b.priority || a.id.localeCompare(b.id)
  )
}

export async function loadBoard(directory, signal, previous = []) {
  const source = await workspace(directory, signal)
  if (!source) return
  const cwd = source.directory
  const issues = await bd(cwd, signal, "list", "--all", "--brief", "--limit", "0")
  const blocked = new Map((await bd(cwd, signal, "blocked")).map(i => [i.id, i.blocked_by ?? []]))
  const ready = new Set((await bd(cwd, signal, "ready", "--brief", "--limit", "0")).map(i => i.id))
  const items = orderIssues(issues, blocked, ready, previous)
  const done = items.filter(item => item.category === "done").length
  const cancelled = items.filter(item => item.category === "cancelled").length
  const preview = items.slice(0, 25)
  return { projectName: source.projectName, items, preview, done, cancelled, total: issues.length - cancelled }
}
