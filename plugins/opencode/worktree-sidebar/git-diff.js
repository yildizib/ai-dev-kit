// Reads diffs with git directly. Asking the OpenCode API for another worktree makes the
// server keep that directory open, and /reload then fails once the worktree is deleted.
import { execFile } from "node:child_process"
import { lstat, readFile, readlink } from "node:fs/promises"
import { join } from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)
const MAX_UNTRACKED_BYTES = 5 * 1024 * 1024
const DIFF_OPTIONS = [
  "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-relative",
  "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/",
]

export async function git(cwd, args, signal, { timeout = 30000, maxBuffer = 64 * 1024 * 1024 } = {}) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" }
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[key]
  const { stdout } = await run("git", args, { cwd, env, signal, timeout, maxBuffer })
  return stdout
}

async function revisions(directory, mode, base, signal) {
  if (mode === "working") return ["HEAD"]
  if (!base) throw new Error(`A base is required for a ${mode} diff`)
  const mergeBase = (await git(directory, ["merge-base", base, "HEAD"], signal)).trim()
  return mode === "committed" ? [mergeBase, "HEAD"] : [mergeBase]
}

function parseNumstat(output) {
  const files = new Map()
  for (const record of output.split("\0")) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(record)
    // Binary files report "-" instead of line counts.
    if (match) files.set(match[3], { file: match[3], additions: Number(match[1]) || 0, deletions: Number(match[2]) || 0 })
  }
  return [...files.values()]
}

// Patch sections follow numstat order. A type change (file to symlink) emits two
// consecutive sections with the same header for a single numstat entry.
function attachPatches(files, output) {
  const sections = output.split(/^(?=diff --git )/m).filter(section => section.startsWith("diff --git "))
  const header = section => section.slice(0, section.indexOf("\n"))
  let index = 0
  const result = files.map(file => {
    let patch = sections[index++] ?? ""
    while (index < sections.length && header(sections[index]) === header(patch)) patch += sections[index++]
    const preamble = patch.split(/^@@ /m, 1)[0]
    const added = /^new file mode /m.test(preamble)
    const deleted = /^deleted file mode /m.test(preamble)
    const typeChanged = (patch.match(/^diff --git /gm)?.length ?? 0) > 1
    return { ...file, patch, status: typeChanged || added === deleted ? "modified" : added ? "added" : "deleted" }
  })
  if (index !== sections.length) throw new Error("Git diff changed while it was being read")
  return result
}

async function untrackedFile(directory, file) {
  const path = join(directory, file)
  const result = { file, patch: "", additions: 0, deletions: 0, status: "added" }
  let content
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) content = Buffer.from(await readlink(path))
    else if (!info.isFile()) return
    else if (info.size > MAX_UNTRACKED_BYTES) return { ...result, more: true }
    else content = await readFile(path)
  } catch (error) {
    if (error.code === "ENOENT") return // Removed since git listed it.
    throw error
  }
  if (!content.length || content.subarray(0, 8000).includes(0)) return result
  const text = content.toString("utf8")
  const terminated = text.endsWith("\n")
  const lines = (terminated ? text.slice(0, -1) : text).split("\n")
  const patch = [`diff --git a/${file} b/${file}`, "new file", "--- /dev/null", `+++ b/${file}`,
    `@@ -0,0 +1,${lines.length} @@`, ...lines.map(line => `+${line}`),
    ...(terminated ? [] : ["\\ No newline at end of file"])].join("\n") + "\n"
  return { ...result, additions: lines.length, patch }
}

async function loadUntracked(directory, signal) {
  const names = (await git(directory, ["ls-files", "--others", "--exclude-standard", "-z"], signal)).split("\0").filter(Boolean)
  const files = []
  for (const name of names) {
    signal?.throwIfAborted()
    const file = await untrackedFile(directory, name)
    if (file) files.push(file)
  }
  return files
}

/** working: HEAD to files on disk; branch: merge-base to files on disk; committed: merge-base to HEAD. */
export async function loadDiff(directory, mode, base, signal) {
  const range = await revisions(directory, mode, base, signal)
  const [numstat, patch, untracked] = await Promise.all([
    git(directory, ["diff", ...DIFF_OPTIONS, "--numstat", "-z", ...range, "--"], signal),
    git(directory, ["diff", ...DIFF_OPTIONS, "--patch", "--unified=3", ...range, "--"], signal),
    mode === "committed" ? [] : loadUntracked(directory, signal),
  ])
  return [...attachPatches(parseNumstat(numstat), patch), ...untracked]
    .sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
}

/** Totals for the sidebar, without producing patches for tracked files. */
export async function loadDiffSummary(directory, mode, base, signal) {
  const range = await revisions(directory, mode, base, signal)
  const [numstat, untracked] = await Promise.all([
    git(directory, ["diff", ...DIFF_OPTIONS, "--numstat", "-z", ...range, "--"], signal),
    mode === "committed" ? [] : loadUntracked(directory, signal),
  ])
  const files = [...parseNumstat(numstat), ...untracked]
  return {
    files: files.length,
    additions: files.reduce((total, file) => total + file.additions, 0),
    deletions: files.reduce((total, file) => total + file.deletions, 0),
  }
}

export async function listBranches(directory, signal) {
  const output = await git(directory,
    ["for-each-ref", "--format=%(symref)%09%(refname:short)", "refs/heads", "refs/remotes"], signal)
  // Symbolic refs such as origin/HEAD only alias another listed branch.
  return output.split("\n").filter(line => line.startsWith("\t")).map(line => line.slice(1))
}
