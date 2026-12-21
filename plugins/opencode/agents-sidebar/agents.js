export const states = {
  running: ["●", "Çalışıyor", "#4ade80"],
  permission: ["◆", "Onay bekliyor", "#fb923c"],
  waiting: ["◷", "Yanıt bekliyor", "#facc15"],
  succeeded: ["✓", "Tamamlandı", "#60a5fa"],
  failed: ["✗", "Hata", "#f87171"],
  interrupted: ["■", "Durduruldu", "#94a3b8"],
  idle: ["○", "Boşta", "#94a3b8"],
}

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
  if (seconds < 60) return `${seconds} sn`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} dk`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} sa`
  return `${Math.floor(seconds / 86400)} gün`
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
      const label = status === "completed" ? "bitti" : status === "error" ? "hata" : "çalışıyor"
      rows.push({
        time: part.time.completed ?? part.time.ran ?? part.time.created,
        text: [part.name, name, label].filter(Boolean).join(" · "),
      })
    }
  }
  return rows.sort((a, b) => b.time - a.time)
}
