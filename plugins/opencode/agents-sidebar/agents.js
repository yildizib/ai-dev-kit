import { t } from "./i18n.js"
export const states = {
  running: ["●", "state.running", "#4ade80"],
  permission: ["◆", "state.permission", "#fb923c"],
  waiting: ["◷", "state.waiting", "#facc15"],
  succeeded: ["✓", "state.succeeded", "#60a5fa"],
  failed: ["✗", "state.failed", "#f87171"],
  interrupted: ["■", "state.interrupted", "#94a3b8"],
  idle: ["○", "state.idle", "#94a3b8"],
}
/** Display name of an agent state in the active language. */
export const stateLabel = state => t(states[state][1])

export async function listAgents(client, session) {
  const agents = new Map()
  const scope = session.projectID === "global"
    ? { directory: session.location.directory } : { project: session.projectID }
  let cursor
  do {
    const page = await client.session.list({ ...scope, archived: false, limit: 100, cursor })
    for (const item of page.data) {
      if (!item.parentID || item.fork || item.time.archived || item.projectID !== session.projectID) continue
      if (scope.directory && item.location.directory !== scope.directory) continue
      agents.set(item.id, item)
    }
    const next = page.cursor?.next
    if (!page.data.length || next === cursor) break
    cursor = next
  } while (cursor)
  return [...agents.values()]
}

export function summarize(sessions, running, permission, waiting, activity) {
  const active = [], past = []
  for (const session of sessions) {
    const id = session.id
    const state = permission(id) ? "permission" : waiting(id) ? "waiting" : running(id) ? "running" : session.outcome ?? "idle"
    const live = state === "running" || state === "permission" || state === "waiting"
    const row = { session, state, live, stamp: Math.max(activity.get(id) ?? 0, session.time.updated) }
    if (live) active.push(row)
    else past.push(row)
  }
  const recent = (a, b) => b.stamp - a.stamp || a.session.id.localeCompare(b.session.id)
  return { active: active.sort(recent), past: past.sort(recent) }
}

export function elapsed(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return t("time.seconds", { n: seconds })
  if (seconds < 3600) return t("time.minutes", { n: Math.floor(seconds / 60) })
  if (seconds < 86400) return t("time.hours", { n: Math.floor(seconds / 3600) })
  return t("time.days", { n: Math.floor(seconds / 86400) })
}

export function timeline(messages) {
  const rows = []
  for (const message of messages) {
    if (message.type !== "assistant") continue
    for (const part of message.content) {
      if (part.type === "text" && part.text.trim()) {
        rows.push({ time: message.time.completed ?? message.time.created, text: part.text.trim() })
      }
      if (part.type !== "tool") continue
      const { status, input } = part.state
      const file = input?.filePath ?? input?.path
      const name = typeof file === "string" ? file.split("/").pop() : ""
      const label = t(status === "completed" ? "tool.completed" : status === "error" ? "tool.error" : "tool.running")
      rows.push({
        time: part.time.completed ?? part.time.ran ?? part.time.created,
        text: [part.name, name, label].filter(Boolean).join(" · "),
      })
    }
  }
  return rows.sort((a, b) => b.time - a.time)
}
