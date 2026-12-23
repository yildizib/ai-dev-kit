import test from "node:test"
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readClaudeUsage, saveClaudeUsage } from "./claude.ts"
import { statusDirectory, statusLine } from "./claude-line.ts"
import { currentClaudeUsage, queryClaudeUsage } from "./claude-live.ts"
import { contextStats, countdown, fromHeaders, fromUsage, sessionUsage, tokens, percent, weeklyMeter } from "./usage.ts"
import { setLang } from "./i18n.js"

setLang("en")
import { contextQuery, summarize } from "./savings.ts"

test("Claude keeps only valid quota data and drops expired windows independently", async t => {
  const dir = await mkdtemp(join(tmpdir(), "claude-quota-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, "claude.json")
  assert.match((await readClaudeUsage(dir)).notice!, /Waiting for quota/)
  const now = Math.floor(Date.now() / 1000)
  await saveClaudeUsage({
    five_hour: { used_percentage: 100, resets_at: now + 60, extra: "private" },
    seven_day: { used_percentage: 24.7, resets_at: now + 86400 },
    other: "private",
  }, dir)
  await saveClaudeUsage({ five_hour: { used_percentage: -1, resets_at: now + 60 } }, dir)
  const raw = await readFile(file, "utf8")
  assert.doesNotMatch(raw, /private/)
  assert.deepEqual((await readClaudeUsage(dir)).windows.map(w => w.remaining), [0, 75])
  const saved = JSON.parse(raw)
  saved.reportedAt = (now - 120) * 1000
  saved.quota.five_hour.resets_at = now - 1
  await writeFile(file, JSON.stringify(saved))
  assert.deepEqual((await readClaudeUsage(dir)).windows, [
    { minutes: 10080, remaining: 75, reset: (now + 86400) * 1000 },
  ])
  await writeFile(file, "{")
  assert.match((await readClaudeUsage(dir)).notice!, /could not be read/)
})

test("live Claude quota replaces the saved report, which is marked stale on failure", async t => {
  const dir = await mkdtemp(join(tmpdir(), "claude-live-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const now = Math.floor(Date.now() / 1000)
  await saveClaudeUsage({ five_hour: { used_percentage: 0, resets_at: now + 3600 } }, dir)
  const live = await currentClaudeUsage(async () => ({ rate_limits: {
    five_hour: { utilization: 43, resets_at: new Date((now + 3600) * 1000 + 425).toISOString() },
    seven_day: { utilization: null, resets_at: null },
  } }), dir)
  assert.deepEqual(live.windows, [{ minutes: 300, remaining: 57, reset: (now + 3600) * 1000 }])
  assert.equal(live.notice, undefined)
  for (const query of [async () => { throw new Error("offline") }, async () => null, async () => ({ rate_limits: null })]) {
    const stale = await currentClaudeUsage(query, dir)
    assert.deepEqual(stale.windows, live.windows)
    assert.match(stale.notice!, /last record/)
  }
})

test("Claude usage query follows the protocol and fails without hanging", async () => {
  const run = (code: string, timeout = 5000) => queryClaudeUsage(process.execPath, ["-e", code], timeout)
  const reply = `require("readline").createInterface({ input: process.stdin }).on("line", l => {
    const r = JSON.parse(l)
    console.log("noise")
    console.log(JSON.stringify({ type: "control_response", response: {
      request_id: r.request_id, subtype: "success", response: { asked: r.request.subtype } } }))
  })`
  assert.deepEqual(await run(reply), { asked: "get_usage" })
  await assert.rejects(run("setInterval(() => {}, 1000)", 200), /timed out/)
  await assert.rejects(run("process.exit(1)"))
  await assert.rejects(queryClaudeUsage("/missing/claude"), /ENOENT/)
})

test("weekly quarters change color only after each boundary", () => {
  const colors = [25, 50, 75, 100].map(p => weeklyMeter(p).color)
  assert.equal(new Set(colors).size, 4)
  assert.deepEqual([1, 26, 51, 76].map(p => weeklyMeter(p).color), colors)
  assert.equal(weeklyMeter(0).bar, "░░ ░░ ░░ ░░")
  assert.equal(weeklyMeter(24).bar, "██ ░░ ░░ ░░")
  assert.equal(weeklyMeter(100).bar, "██ ██ ██ ██")
})

test("cache writes count as misses; empty context has no hit rate", () => {
  const data = { cache: { session: { input: 10, cacheRead: 80, cacheWrite: 10 } },
    compactionCount: 2, buckets: [{ id: "chat", tokens: 1 }, { id: "files", tokens: 1500 }] }
  assert.deepEqual(contextStats(data), { hit: 80, compactions: 2,
    rows: [{ label: "Files", value: "1.5K" }, { label: "Chat", value: "1" }] })
  data.cache.session = { input: 0, cacheRead: 0, cacheWrite: 0 }
  assert.equal(contextStats(data).hit, null)
})

test("compact counts and missing vs zero savings", () => {
  assert.equal(tokens(22322), "22.3K")
  assert.equal(tokens(1128731), "1.1M")
  const partial = summarize({ total_input: 100, total_output: 100, avg_savings_pct: 0 }, null)
  assert.equal(percent(partial.rtk), "%0")
  assert.equal(percent(partial.estimatedPercent), "—")
  assert.equal(partial.savedTokens, null)
})

test("project estimate weights raw totals instead of averaging tool percentages", () => {
  const result = summarize(
    { total_input: 293052, total_output: 279789, avg_savings_pct: 4.56 },
    { produced: 596496, returned: 155860, percent: 73.87 },
  )
  assert.equal(result.savedTokens, 123422)
  assert.equal(tokens(result.savedTokens), "123.4K")
  assert.equal(percent(result.estimatedPercent), "%27,9")
})

test("context savings exclude reports and do not offset another session's savings", () => {
  const db = new DatabaseSync(":memory:")
  try {
    db.exec("CREATE TABLE events(session_id, agent, subagent, tool, kind, sandbox_bytes, returned_bytes)")
    const savings = db.prepare(contextQuery)
    assert.equal(savings.get()!.percent, null)
    db.exec(`INSERT INTO events VALUES
      (1,'oc',NULL,'ctx_execute','call',100,20),
      (2,'oc',NULL,'ctx_execute','call',100,110),
      (2,'oc',NULL,'ctx_stats','call',100,0)`)
    assert.deepEqual({ ...savings.get() }, { produced: 200, returned: 130, percent: 40 })
  } finally {
    db.close()
  }
})

test("weekly-only plans use the actual duration, not the primary slot", () => {
  const result = fromUsage({ rate_limit: {
    primary_window: { limit_window_seconds: 604800, used_percent: 85, reset_at: 1900000000 },
    secondary_window: null,
  } })
  assert.deepEqual(result.windows, [{ minutes: 10080, remaining: 15, reset: 1900000000000 }])
})

test("missing or invalid usage never appears as full quota", () => {
  const headers = new Headers({ "x-codex-primary-window-minutes": "300", "x-codex-primary-reset-at": "1900000000" })
  for (const percent of ["", "nan", "101", "-1"]) {
    headers.set("x-codex-primary-used-percent", percent)
    assert.deepEqual(fromHeaders(headers), [])
  }
  headers.set("x-codex-primary-used-percent", "100")
  assert.equal(fromHeaders(headers)[0].remaining, 0)
  assert.deepEqual(fromUsage({ rate_limit: null }).windows, [])
})

test("session tokens exclude other providers and separate cache reads", () => {
  const tokens = { input: 20, output: 5, cache: { read: 100 } }
  assert.deepEqual(sessionUsage([
    { type: "assistant", model: { providerID: "openai" }, tokens },
    { type: "assistant", model: { providerID: "other" }, tokens },
    { type: "user" },
  ]), { input: 20, output: 5, cache: 100 })
})

test("countdown rounds up minutes and never goes negative", () => {
  assert.equal(countdown(86399999), "1d 0h")
  assert.equal(countdown(-10), "0m")
})

test("the Claude status line joins model, context, quota and branch, and leaves out what is missing", () => {
  const input = {
    model: { display_name: "Opus" },
    context_window: { used_percentage: 8.4 },
    rate_limits: { five_hour: { used_percentage: 23.5 }, seven_day: { used_percentage: 41.2 } },
  }
  assert.equal(statusLine(input, "main"), "[Opus] ctx 8% | 5h 24% | 7d 41% | main")
  assert.equal(statusLine(input), "[Opus] ctx 8% | 5h 24% | 7d 41%")
  // no quota (an API key, or before the first reply) and no branch
  assert.equal(statusLine({ model: { display_name: "Opus" }, context_window: { used_percentage: null } }), "[Opus]")
  assert.equal(statusLine({}, "dev"), "dev")
  assert.equal(statusLine({}), "")
  // values out of range or of the wrong type are clamped or dropped
  assert.equal(statusLine({ context_window: { used_percentage: 140 }, rate_limits: { five_hour: { used_percentage: "x" } } }), "ctx 100%")
})

test("the status line reads the folder from workspace.current_dir, then cwd", () => {
  assert.equal(statusDirectory({ workspace: { current_dir: "/a" }, cwd: "/b" }), "/a")
  assert.equal(statusDirectory({ cwd: "/b" }), "/b")
  assert.equal(statusDirectory({ workspace: { current_dir: "" } }), undefined)
})
