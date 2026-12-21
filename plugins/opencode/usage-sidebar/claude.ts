import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { t } from "./i18n.js"
import { claudeWindows, type Snapshot } from "./usage.ts"

const cache = join(homedir(), ".cache", "opencode-usage-sidebar")

export async function saveClaudeUsage(limits: unknown, directory = cache) {
  const reportedAt = Date.now()
  const windows = claudeWindows(limits, reportedAt)
  if (!windows.length) return
  // Only persist numeric quota fields, never the status line payload.
  const quota = Object.fromEntries(windows.map(w => [
    w.minutes === 300 ? "five_hour" : "seven_day",
    { used_percentage: 100 - w.remaining, resets_at: w.reset / 1000 },
  ]))
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = join(directory, `claude-${process.pid}.tmp`)
  await writeFile(temp, JSON.stringify({ reportedAt, quota }), { mode: 0o600, flag: "wx" })
  await rename(temp, join(directory, "claude.json"))
}

export async function readClaudeUsage(directory = cache): Promise<Snapshot> {
  try {
    const { reportedAt, quota } = JSON.parse(await readFile(join(directory, "claude.json"), "utf8"))
    const now = Date.now()
    if (!Number.isSafeInteger(reportedAt) || reportedAt <= 0 || reportedAt > now) throw new Error("Invalid report time")
    const windows = claudeWindows(quota, reportedAt).filter(w => w.reset > now)
    return windows.length ? { windows, reportedAt } : { windows, notice: t("notice.claudeWaiting") }
  } catch (error) {
    return { windows: [], notice: (error as NodeJS.ErrnoException).code === "ENOENT" ? t("notice.claudeWaiting") : t("notice.claudeUnreadable") }
  }
}
