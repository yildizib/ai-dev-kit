#!/usr/bin/env node
// Checks the language support of every plugin:
//  - devkit-env.js / devkit-env.mjs and i18n.js are identical to the reference copy
//  - every locale pair (en/tr) defines the same keys with the same {placeholders}
// Locale pairs: locales/en.{js,ts} + locales/tr.{js,ts}, and the exported `catalogs`
// of *-text.mjs modules.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins")
const referenceDir = join(root, "opencode", "beads-sidebar")
const problems = []
let pairs = 0

const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",")

function walk(dir, depth = 0) {
  if (depth > 4) return []
  return readdirSync(dir).flatMap(name => {
    if (name === "node_modules" || name === "coverage" || name.startsWith(".git")) return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path, depth + 1) : [path]
  })
}

// Keys and values of a TypeScript locale file, read as text (no TS runtime needed).
function parseTs(path) {
  const out = {}
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*['"]([^'"]+)['"]\s*:\s*(['"`])(.*)\2\s*,?\s*$/)
    if (m) out[m[1]] = m[3]
  }
  return out
}
async function load(path) {
  return path.endsWith(".ts") ? parseTs(path) : (await import(pathToFileURL(path).href)).default
}
function compare(name, en, tr) {
  pairs++
  for (const key of Object.keys(en)) {
    if (!(key in tr)) problems.push(`${name}: "${key}" missing in tr`)
    else if (placeholders(en[key]) !== placeholders(tr[key])) problems.push(`${name}: "${key}" placeholders differ`)
  }
  for (const key of Object.keys(tr)) if (!(key in en)) problems.push(`${name}: "${key}" missing in en`)
}

const files = walk(root)
const reference = file => readFileSync(join(referenceDir, file), "utf8")
for (const path of files) {
  const base = path.split("/").pop()
  const name = relative(root, path)
  if (base === "devkit-env.js" || base === "devkit-env.mjs") {
    if (readFileSync(path, "utf8") !== reference("devkit-env.js")) problems.push(`${name}: differs from the reference devkit-env.js`)
  }
  if (base === "i18n.js" && readFileSync(path, "utf8") !== reference("i18n.js")) problems.push(`${name}: differs from the reference i18n.js`)
  const locale = path.match(/^(.*\/locales)\/en\.(js|ts)$/)
  if (locale) {
    const trPath = join(locale[1], `tr.${locale[2]}`)
    if (!existsSync(trPath)) problems.push(`${name}: tr locale file is missing`)
    else compare(relative(root, dirname(locale[1])), await load(path), await load(trPath))
  }
  if (/-text\.mjs$/.test(base)) {
    const { catalogs } = await import(pathToFileURL(path).href)
    compare(name, catalogs.en, catalogs.tr)
  }
}
if (problems.length) {
  console.error(problems.join("\n"))
  process.exit(1)
}
console.log(`i18n ok (${pairs} locale pairs)`)
