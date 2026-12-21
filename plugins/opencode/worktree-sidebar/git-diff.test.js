import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, test } from "node:test"
import { listBranches, loadDiff, loadDiffSummary } from "./git-diff.js"
import { loadWorktrees } from "./worktrees.js"

let root, main, tree
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid",
  "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8", stdio: "pipe" })
const totals = files => ({
  files: files.length,
  additions: files.reduce((sum, file) => sum + file.additions, 0),
  deletions: files.reduce((sum, file) => sum + file.deletions, 0),
})

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "worktree-sidebar-")))
  main = join(root, "main")
  tree = join(root, "tree")
  git(root, "init", "-q", "-b", "develop", main)
  await writeFile(join(main, "a.txt"), "one\ntwo\n")
  await writeFile(join(main, "gone.txt"), "bye\n")
  await writeFile(join(main, "link"), "plain\n")
  git(main, "add", ".")
  git(main, "commit", "-qm", "base")
  git(main, "worktree", "add", "-q", "-b", "feature/x", tree)
  await writeFile(join(tree, "committed.txt"), "c\n")
  git(tree, "add", ".")
  git(tree, "commit", "-qm", "feature")
})
afterEach(() => rm(root, { recursive: true, force: true }))

test("separates working, committed and branch changes", async () => {
  await writeFile(join(tree, "a.txt"), "one\nTWO\n")
  await rm(join(tree, "gone.txt"))
  await writeFile(join(tree, "yeni dosya ş.txt"), "x\ny")
  const summarize = files => files.map(f => [f.file, f.status, f.additions, f.deletions])
  const local = [["a.txt", "modified", 1, 1], ["gone.txt", "deleted", 0, 1], ["yeni dosya ş.txt", "added", 2, 0]]
  const committed = ["committed.txt", "added", 1, 0]

  const working = await loadDiff(tree, "working")
  assert.deepEqual(summarize(working), local)
  assert.match(working[0].patch, /-two\n\+TWO/)
  assert.match(working[2].patch, /@@ -0,0 \+1,2 @@\n\+x\n\+y\n\\ No newline/)
  assert.deepEqual(summarize(await loadDiff(tree, "committed", "refs/heads/develop")), [committed])
  assert.deepEqual(summarize(await loadDiff(tree, "branch", "develop")), [local[0], committed, local[1], local[2]])
})

test("summary matches the detailed diff, including binary files and type changes", async () => {
  await writeFile(join(tree, "bin"), Buffer.from([1, 0, 2]))
  await rm(join(tree, "link"))
  await symlink("a.txt", join(tree, "link"))
  await writeFile(join(tree, "a.txt"), "one\ndiff --git a/x b/x\n")
  for (const mode of ["working", "branch"]) {
    const files = await loadDiff(tree, mode, "develop")
    assert.deepEqual(await loadDiffSummary(tree, mode, "develop"), totals(files))
    assert.equal(files.find(f => f.file === "link").status, "modified")
    assert.match(files.find(f => f.file === "a.txt").patch, /^diff --git a\/a\.txt/)
  }
})

test("handles merge conflicts", async () => {
  await writeFile(join(tree, "a.txt"), "tree\n")
  git(tree, "commit", "-qam", "tree")
  await writeFile(join(main, "a.txt"), "main\n")
  git(main, "commit", "-qam", "main")
  assert.throws(() => git(tree, "merge", "develop"))
  const files = await loadDiff(tree, "working")
  assert.deepEqual(files.map(f => f.file), ["a.txt"])
  assert.deepEqual(await loadDiffSummary(tree, "working"), totals(files))
})

test("a deleted worktree is skipped and its diff rejects", async () => {
  assert.equal((await loadWorktrees(main)).length, 2)
  await rm(tree, { recursive: true })
  assert.deepEqual((await loadWorktrees(main)).map(row => row.branch), ["develop"])
  await assert.rejects(loadDiffSummary(tree, "working"), { code: "ENOENT" })
})

test("lists local and remote branches without symbolic refs", async () => {
  git(main, "update-ref", "refs/remotes/origin/develop", "HEAD")
  git(main, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop")
  assert.deepEqual(await listBranches(tree), ["develop", "feature/x", "origin/develop"])
})

// Regression: location-scoped API calls leave the worktree open on the server and break /reload.
test("plugin sources never send a worktree location to the OpenCode API", async () => {
  for (const name of (await readdir(import.meta.dirname)).filter(name => name.endsWith(".tsx"))) {
    assert.doesNotMatch(await readFile(join(import.meta.dirname, name), "utf8"), /client\.vcs|location:\s*\{/, name)
  }
})
