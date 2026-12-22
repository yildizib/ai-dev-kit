import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import { createInterface } from "node:readline"
import { readClaudeUsage, saveClaudeUsage } from "./claude.ts"
import { resolveTool } from "./devkit-env.js"
import { t } from "./i18n.js"
import { claudeWindows, type Snapshot } from "./usage.ts"

const args = [
  "-p", "--output-format", "stream-json", "--verbose", "--input-format", "stream-json",
  "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence", "--tools", "",
]

/** Converts a get_usage response to the status line's rate_limits shape. */
export function statusLineLimits(response: unknown) {
  const limits = (response as { rate_limits?: Record<string, unknown> } | null)?.rate_limits
  return Object.fromEntries(["five_hour", "seven_day"].flatMap(key => {
    const entry = limits?.[key] as { utilization?: unknown; resets_at?: unknown } | null | undefined
    if (typeof entry?.resets_at !== "string") return []
    return [[key, {
      used_percentage: entry.utilization,
      resets_at: Math.floor(Date.parse(entry.resets_at) / 1000),
    }]]
  }))
}

/** Asks Claude Code for the current quota. Sends no prompt, so no model is called. */
export function queryClaudeUsage(command = resolveTool("claude"), commandArgs = args, timeoutMs = 8000) {
  return new Promise<unknown>((resolve, reject) => {
    const child = spawn(command, commandArgs, { cwd: tmpdir(), stdio: ["pipe", "pipe", "ignore"] })
    const lines = createInterface({ input: child.stdout })
    const finish = (settle: () => void) => {
      clearTimeout(timer)
      lines.close()
      child.kill("SIGKILL")
      settle()
    }
    const fail = (error: Error) => finish(() => reject(error))
    const timer = setTimeout(() => fail(new Error("Claude usage query timed out")), timeoutMs)
    const send = (subtype: string) => child.stdin.write(
      JSON.stringify({ type: "control_request", request_id: subtype, request: { subtype } }) + "\n")

    child.on("error", fail)
    child.stdin.on("error", fail)
    child.on("close", () => fail(new Error("Claude exited before reporting usage")))
    lines.on("line", line => {
      let message
      try {
        message = JSON.parse(line)
      } catch {
        return // Not a protocol message.
      }
      if (message?.type !== "control_response") return
      const { request_id, subtype, response } = message.response ?? {}
      if (subtype !== "success") return fail(new Error("Claude rejected the usage query"))
      if (request_id === "initialize") send("get_usage")
      if (request_id === "get_usage") finish(() => resolve(response))
    })
    send("initialize")
  })
}

export async function currentClaudeUsage(query: () => Promise<unknown> = queryClaudeUsage, directory?: string): Promise<Snapshot> {
  try {
    const limits = statusLineLimits(await query())
    const reportedAt = Date.now()
    const windows = claudeWindows(limits, reportedAt)
    if (windows.length) {
      // The saved copy is only a fallback; failing to write it must not hide live data.
      await saveClaudeUsage(limits, directory).catch(() => undefined)
      return { windows, reportedAt }
    }
  } catch {
    // Fall back to the last saved report, marked as stale below.
  }
  const saved = await readClaudeUsage(directory)
  return saved.windows.length ? { ...saved, notice: t("notice.claudeStale") } : saved
}

const shareMs = 10_000
let shared: { at: number; snapshot: Promise<Snapshot> } | undefined

/** Shares one query between panels that refresh at about the same time. */
export function sharedClaudeUsage() {
  if (!shared || Date.now() - shared.at > shareMs) {
    shared = { at: Date.now(), snapshot: currentClaudeUsage() }
  }
  return shared.snapshot
}
