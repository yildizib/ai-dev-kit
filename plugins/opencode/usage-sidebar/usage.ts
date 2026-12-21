import { t } from "./i18n.js"
export type Window = { minutes: number; remaining: number; reset: number }
export type Snapshot = { windows: Window[]; plan?: string; notice?: string; reportedAt?: number }

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })
export const tokens = (value?: number | null) => value == null ? "—" : compact.format(value)
export const percent = (value?: number | null) =>
  value == null ? "—" : `%${value.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`

export function weeklyMeter(remaining: number) {
  const color = remaining <= 25 ? "#f87171" : remaining <= 50 ? "#fb923c"
    : remaining <= 75 ? "#facc15" : "#4ade80"
  const bar = [0, 25, 50, 75].map(start => {
    const count = Math.min(2, Math.max(0, Math.ceil((remaining - start) / 12.5)))
    return "█".repeat(count) + "░".repeat(2 - count)
  }).join(" ")
  return { color, bar }
}

const labels: Record<string, string> = {
  codemode: "Code Mode", cm_catalog: "Tools", skills: "Skills", shell: "Shell",
  files: "Files", chat: "Chat", baseline: "Baseline", mcp: "MCP", reasoning: "Reasoning",
  agents_global: "Global agents", agents_local: "Local agents", compaction: "Compaction",
}

export function contextStats(data: {
  cache: { session: { input: number; cacheRead: number; cacheWrite: number } }
  compactionCount: number
  buckets: { id: string; tokens: number }[]
}) {
  const { input, cacheRead, cacheWrite } = data.cache.session
  const total = input + cacheRead + cacheWrite
  return {
    hit: total > 0 ? 100 * cacheRead / total : null,
    compactions: data.compactionCount,
    rows: data.buckets.filter(b => b.tokens > 0).sort((a, b) => b.tokens - a.tokens)
      .map(b => ({ label: labels[b.id] ?? b.id, value: tokens(b.tokens) })),
  }
}

function meter(minutes: number, used: unknown, reset: unknown): Window[] {
  if (minutes !== 300 && minutes !== 10080) return []
  if (typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > 100) return []
  if (typeof reset !== "number" || !Number.isSafeInteger(reset) || reset <= 0) return []
  return [{ minutes, remaining: Math.round(100 - used), reset: reset * 1000 }]
}

export function claudeWindows(limits: unknown, now: number) {
  if (!limits || typeof limits !== "object") return []
  return ["five_hour", "seven_day"].flatMap(key => {
    const entry = (limits as Record<string, unknown>)[key]
    if (!entry || typeof entry !== "object") return []
    const { used_percentage, resets_at } = entry as Record<string, unknown>
    return meter(key === "five_hour" ? 300 : 10080, used_percentage, resets_at)
  }).filter(w => w.reset > now && w.reset <= now + w.minutes * 60000 + 60000)
}

export function fromHeaders(headers: Headers) {
  return ["primary", "secondary"].flatMap(key => {
    const prefix = `x-codex-${key}-`
    const value = (name: string) => Number(headers.get(prefix + name)?.trim() || NaN)
    return meter(value("window-minutes"), value("used-percent"), value("reset-at"))
  })
}

export function fromUsage(data: unknown): Snapshot {
  if (!data || typeof data !== "object") return { windows: [] }
  const { rate_limit, plan_type } = data as Record<string, unknown>
  const windows = ["primary_window", "secondary_window"].flatMap(key => {
    const w = (rate_limit as Record<string, Record<string, unknown>> | null)?.[key]
    if (typeof w?.limit_window_seconds !== "number") return []
    return meter(w.limit_window_seconds / 60, w.used_percent, w.reset_at)
  })
  const plan = typeof plan_type === "string" && /^[a-z0-9_-]{1,24}$/i.test(plan_type) ? plan_type : undefined
  return { windows, plan }
}

export function countdown(ms: number) {
  const minutes = Math.max(0, Math.ceil(ms / 60000))
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return t("time.daysHours", { d: Math.floor(hours / 24), h: hours % 24 })
  return hours ? t("time.hoursMinutes", { h: hours, m: minutes % 60 }) : t("time.minutes", { m: minutes })
}

type Message = { type: string; model?: unknown; tokens?: { input: number; output: number; cache: { read: number } } }
export function sessionUsage(messages: Message[]) {
  const totals = { input: 0, output: 0, cache: 0 }
  for (const message of messages) {
    if (message.type !== "assistant" || !message.tokens) continue
    if ((message.model as { providerID?: string } | undefined)?.providerID !== "openai") continue
    totals.input += message.tokens.input
    totals.output += message.tokens.output
    totals.cache += message.tokens.cache.read
  }
  return totals
}
