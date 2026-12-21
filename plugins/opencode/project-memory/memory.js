import { readFile, readdir, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { lang, t } from "./i18n.js"

export function fold(value) {
  return value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replaceAll("ı", "i")
}

const key = name => fold(name).replace(/[^\p{L}\p{N}]/gu, "")

async function optional(path) {
  try {
    return await readFile(path, "utf8")
  } catch (error) {
    if (error.code !== "ENOENT") throw error
    return ""
  }
}

export async function workspace(directory) {
  const start = await realpath(directory)
  for (let root = start; ; root = dirname(root)) {
    if (root === homedir() && start !== root) break
    const entries = await readdir(root)
    if (entries.includes(".git") || entries.includes(".serena") || entries.includes(".beads")) {
      let name = basename(root)
      let common = root
      if (entries.includes(".git") && (await stat(join(root, ".git"))).isFile()) {
        const link = await optional(join(root, ".git"))
        if (link.startsWith("gitdir:")) {
          const gitdir = resolve(root, link.slice(7).trim())
          const ref = await optional(join(gitdir, "commondir"))
          if (ref) {
            common = dirname(resolve(gitdir, ref.trim()))
            name = basename(common)
          }
        }
      }
      const config = await optional(join(root, ".serena", "project.yml"))
      const alias = config.match(/^project_name:\s*["']?([^"'\r\n#]+)/m)?.[1]?.trim()
      return { root, common, name, alias }
    }
    if (root === dirname(root)) break
  }
  return { root: start, common: start, name: basename(start) || start }
}

function category(title, path, tags) {
  const hint = fold(`${title} ${path} ${tags}`)
  if (/hata|cozum|troubleshoot|bug|fix|incident/.test(hint)) return "troubleshooting"
  if (/karar|decision|policy|tercih|ilke|yetki|secim|kural/.test(hint)) return "decisions"
  if (/ogren|learn|lesson|retrospect/.test(hint)) return "learned"
  return "technical"
}

function parseNote(text, path, source, project, updated) {
  const header = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  const body = text.slice(header?.[0].length ?? 0).trim()
  const meta = header?.[1] ?? ""
  const title = meta.match(/^title:[ \t]*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, "")
    || body.match(/^#\s+(.+)$/m)?.[1] || basename(path, ".md")
  const tags = meta.match(/^tags:[ \t]*(.*(?:\r?\n[ \t]*- .*)*)/m)?.[1].replace(/\r?\n[ \t]*- /g, " ").trim()
  return { title, body, path, project, source, updated, tags,
    category: category(title, path, tags ?? ""), search: fold(`${title} ${body} ${tags ?? ""} ${path}`) }
}

async function scan(folder, visit, errors, prefix = "") {
  let entries
  try {
    entries = await readdir(folder, { withFileTypes: true })
  } catch (error) {
    if (error.code !== "ENOENT") errors.add(t("error.folderUnreadable"))
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue
    const path = join(prefix, entry.name)
    const file = join(folder, entry.name)
    if (entry.isDirectory()) await scan(file, visit, errors, path)
    else if (entry.isFile() && /\.md$/i.test(path)) {
      try {
        const info = await stat(file)
        if (info.size > 4 * 1024 * 1024) {
          errors.add(t("error.noteTooLarge"))
          continue
        }
        visit(path, await readFile(file, "utf8"), info.mtimeMs)
      } catch {
        errors.add(t("error.notesUnreadable"))
      }
    }
  }
}

export async function loadMemory(directory, home = homedir()) {
  const project = await workspace(directory)
  const aliases = new Set([project.name, project.alias, basename(project.root)].filter(Boolean).map(key))
  const active = { name: project.name, items: [] }
  const general = { name: t("memory.general"), items: [] }
  const others = new Map()
  const errors = new Set()
  const add = (group, path, text, source, updated) =>
    group.items.push(parseNote(text, path, source, group.name, updated))

  function groupFor(path, vault) {
    const [area, ...folders] = dirname(path).split("/")
    let name = vault
    if (key(area) === "projects") {
      if (!folders.length) return general
      const owned = folders.length > 1 && key(folders[0]) === key(basename(home))
      name = folders[owned ? 1 : 0]
    } else if (key(vault) === "main") return general
    if (aliases.has(key(name))) return active
    if (!others.has(key(name))) others.set(key(name), { name, items: [] })
    return others.get(key(name))
  }

  let vaults = {}
  try {
    const config = await optional(join(home, ".basic-memory", "config.json"))
    vaults = config ? JSON.parse(config).projects ?? {} : { main: join(home, "basic-memory") }
  } catch {
    errors.add(t("error.settingsUnreadable"))
  }
  for (const [name, entry] of Object.entries(vaults)) {
    const path = typeof entry === "string" ? entry : entry?.local_sync_path || entry?.path
    if (!path || (!path.startsWith("/") && !path.startsWith("~/"))) continue
    await scan(path.replace(/^~\//, `${home}/`), (file, text, time) =>
      add(groupFor(file, name), file, text, "Basic Memory", time), errors)
  }
  for (const root of new Set([project.root, project.common])) {
    await scan(join(root, ".serena", "memories"), (file, text, time) =>
      add(active, file, text, "Serena", time), errors)
  }
  const groups = [active, general, ...[...others.values()].sort((a, b) => a.name.localeCompare(b.name, lang))]
    .filter(group => group === active || group.items.length)
  for (const group of groups) group.items.sort((a, b) => b.updated - a.updated || a.title.localeCompare(b.title, lang))
  return { groups, errors: [...errors], project }
}
