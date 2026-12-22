// Shared devkit helpers: tool lookup and language detection.
// Keep this file identical in every plugin (checked by scripts/check-devkit-env.sh).
import { constants, readFileSync, statSync, accessSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"

export class ToolNotFoundError extends Error {
  constructor(tool) {
    super(`${tool} was not found`)
    this.name = "ToolNotFoundError"
    this.code = "ERR_TOOL_NOT_FOUND"
    this.tool = tool
  }
}

/** Where devkit keeps its files: $DEVKIT_HOME, default ~/.devkit. */
export function devkitHome(env = process.env) {
  return env.DEVKIT_HOME || join(homedir(), ".devkit")
}

// The legacy location is read only when the main one does not exist.
function configPaths(env) {
  return [
    join(devkitHome(env), "config.json"),
    join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "devkit", "config.json"),
  ]
}

/** Reads <devkit home>/config.json written by `devkit install`. Missing or invalid file means no config. */
export function readConfig(env = process.env) {
  for (const path of configPaths(env)) {
    try {
      const config = JSON.parse(readFileSync(path, "utf8"))
      if (config && typeof config === "object") return config
    } catch {
      // try the next location
    }
  }
  return {}
}

function isExecutable(path) {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Finds a tool. Order: DEVKIT_<NAME> env override, path recorded by devkit at install time, PATH.
 * Throws ToolNotFoundError when nothing usable is found.
 */
export function resolveTool(name, { env = process.env, config = readConfig(env) } = {}) {
  const override = env[`DEVKIT_${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`]
  if (override && isAbsolute(override) && isExecutable(override)) return override
  const recorded = config.tools?.[name]
  if (typeof recorded === "string" && isAbsolute(recorded) && isExecutable(recorded)) return recorded
  for (const directory of (env.PATH ?? "").split(delimiter)) {
    if (!directory) continue
    const candidate = join(directory, name)
    if (isExecutable(candidate)) return candidate
  }
  throw new ToolNotFoundError(name)
}

/** Picks a supported language: DEVKIT_LANG, config.lang, system locale, then "en". */
export function detectLang(supported, { env = process.env, config = readConfig(env) } = {}) {
  const system = env.LC_ALL || env.LC_MESSAGES || env.LANG || ""
  for (const candidate of [env.DEVKIT_LANG, config.lang, system]) {
    const code = String(candidate ?? "").toLowerCase().split(/[._@-]/)[0]
    if (supported.includes(code)) return code
  }
  return "en"
}
