import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { realpath } from "node:fs/promises"
import { homedir } from "node:os"
import { resolveTool } from "./devkit-env.js"
import { join } from "node:path"
import { promisify } from "node:util"

const exec = promisify(execFile)
const options = { timeout: 4000, maxBuffer: 65536 }
export type Savings = {
  rtk: number | null
  context: number | null
  estimatedPercent: number | null
  savedTokens: number | null
}

type RtkSummary = { total_input: number; total_output: number; avg_savings_pct: number }
type ContextTotals = { produced: number; returned: number; percent: number }

export function summarize(rtk: RtkSummary | null, context: ContextTotals | null): Savings {
  const result: Savings = {
    rtk: rtk && rtk.total_input > 0 && Number.isFinite(rtk.avg_savings_pct) ? rtk.avg_savings_pct : null,
    context: context && Number.isFinite(context.percent) ? context.percent : null,
    estimatedPercent: null,
    savedTokens: null,
  }
  if (!rtk || !context || result.rtk === null || result.context === null) return result
  if (![rtk.total_input, rtk.total_output, context.produced, context.returned]
    .every(n => Number.isSafeInteger(n) && n >= 0)) return result
  const before = rtk.total_input + context.produced / 4
  const after = rtk.total_output + context.returned / 4
  result.savedTokens = Math.round(before - after)
  result.estimatedPercent = 100 * (before - after) / before
  return result
}

// Context Mode counts saved bytes per session/agent group before taking the ratio.
export const contextQuery = `
  SELECT SUM(produced) AS produced, SUM(returned) AS returned,
         100.0 * SUM(MAX(0, produced - returned)) / NULLIF(SUM(produced), 0) AS percent
  FROM (
    SELECT COALESCE(SUM(sandbox_bytes), 0) AS produced,
           COALESCE(SUM(returned_bytes), 0) AS returned
    FROM events
    WHERE tool IS NOT NULL AND kind <> 'cost' AND tool <> 'ctx_stats'
    GROUP BY session_id, agent, subagent
  )`

async function contextTotals(cwd: string): Promise<ContextTotals | null> {
  const repo = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { ...options, cwd }).catch(() => null)
  const root = await realpath(repo?.stdout.trim() || cwd)
  const key = createHash("sha256").update(root).digest("hex").slice(0, 16)
  const base = process.env.CONTEXT_MODE_DATA_DIR || join(homedir(), ".context-mode")
  const db = join(base, "projects", key, "context.db")
  const { stdout } = await exec(resolveTool("sqlite3"), ["-readonly", "-json", db, contextQuery], options)
  return JSON.parse(stdout)[0] ?? null
}

export async function projectSavings(cwd: string): Promise<Savings> {
  const [rtk, context] = await Promise.all([
    Promise.resolve().then(() => exec(resolveTool("rtk"), ["gain", "--project", "--format", "json"], { ...options, cwd }))
      .then(({ stdout }) => JSON.parse(stdout).summary ?? null).catch(() => null),
    contextTotals(cwd).catch(() => null),
  ])
  return summarize(rtk, context)
}
