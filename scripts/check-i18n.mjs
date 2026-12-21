#!/usr/bin/env node
// Checks every plugin that ships a locales/ folder:
//  - en and tr define exactly the same keys, with the same {placeholders}
//  - devkit-env.js and i18n.js are identical to the reference copy
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins")
const referenceDir = join(root, "opencode", "beads-sidebar")
const shared = ["devkit-env.js", "i18n.js"]
const problems = []

function pluginDirs() {
  return readdirSync(root).flatMap(agent =>
    readdirSync(join(root, agent)).map(name => join(root, agent, name)).filter(dir =>
      statSync(dir).isDirectory() && existsSync(join(dir, "locales"))))
}
const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",")

for (const dir of pluginDirs()) {
  const name = relative(root, dir)
  for (const file of shared) {
    if (!existsSync(join(dir, file))) continue
    if (readFileSync(join(dir, file), "utf8") !== readFileSync(join(referenceDir, file), "utf8"))
      problems.push(`${name}: ${file} differs from the reference copy`)
  }
  const [en, tr] = await Promise.all(["en", "tr"].map(async lang =>
    (await import(pathToFileURL(join(dir, "locales", `${lang}.js`)).href)).default))
  for (const key of Object.keys(en)) {
    if (!(key in tr)) problems.push(`${name}: "${key}" missing in tr`)
    else if (placeholders(en[key]) !== placeholders(tr[key])) problems.push(`${name}: "${key}" placeholders differ`)
  }
  for (const key of Object.keys(tr)) if (!(key in en)) problems.push(`${name}: "${key}" missing in en`)
}
if (problems.length) {
  console.error(problems.join("\n"))
  process.exit(1)
}
console.log(`i18n ok (${pluginDirs().length} plugins)`)
