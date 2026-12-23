#!/usr/bin/env node
// Checks that every copy of the shared task core (plugins/**/task-core/*.ts) is identical to the reference in plugins/shared/task-core.
// Edit the reference, then run `node scripts/check-shared.mjs --fix` to refresh the copies.
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins")
const referenceDir = join(root, "shared", "task-core")
const fix = process.argv.includes("--fix")
const sources = readdirSync(referenceDir).filter(name => name.endsWith(".ts") && !name.endsWith(".test.ts"))
function copies(dir, depth = 0) {
  if (depth > 5) return []
  return readdirSync(dir).flatMap(name => {
    if (name === "node_modules" || name.startsWith(".git")) return []
    const path = join(dir, name)
    if (!statSync(path).isDirectory()) return []
    if (name === "task-core" && path !== referenceDir) return [path]
    return copies(path, depth + 1)
  })
}
// The Claude Code contract file cannot import: types/index.d.ts is the shared types followed by its own declare-module block.
const contract = join(root, "claude", "task-tracker", "types", "index.d.ts")
const sharedTypes = readFileSync(join(referenceDir, "types.ts"), "utf8")
const problems = []
let checked = 0
for (const dir of copies(root)) {
  for (const name of readdirSync(dir).filter(n => n.endsWith(".ts"))) {
    if (!sources.includes(name)) { problems.push(`${relative(root, join(dir, name))}: not in the reference`); continue }
    checked++
    const copy = join(dir, name)
    if (readFileSync(copy, "utf8") !== readFileSync(join(referenceDir, name), "utf8")) {
      if (fix) copyFileSync(join(referenceDir, name), copy)
      else problems.push(`${relative(root, copy)}: differs from shared/task-core/${name}`)
    }
  }
}
const contractText = existsSync(contract) ? readFileSync(contract, "utf8") : ""
const block = contractText.slice(contractText.indexOf("declare module"))
const expected = `${sharedTypes}\n${block}`
if (contractText !== expected) {
  if (fix && block.startsWith("declare module")) writeFileSync(contract, expected)
  else problems.push(`${relative(root, contract)}: does not start with shared/task-core/types.ts`)
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1) }
console.log(`shared task-core ok (${checked} files)`)
