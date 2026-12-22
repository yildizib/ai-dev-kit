import { Plugin } from "@opencode/plugin/tui"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { elapsed, listAgents, stateLabel, states, summarize, timeline } from "./agents.js"
import { t } from "./i18n.js"

type Row = ReturnType<typeof summarize>["active"][number]
type Activity = ReturnType<typeof timeline>

export default Plugin.define({
  id: "local.agents-sidebar",
  setup(context) {
    const { client, data, ui } = context
    const text = context.theme.text
    const name = (row: Row) => row.session.agent || "Agent"
    const title = (row: Row) => row.session.title || name(row)
    const Agents = (props: { sessionID: string }) => {
      const [expanded, toggle] = createSignal(false)
      const [legendOpen, setLegendOpen] = createSignal(false)
      const [sessions, setSessions] = createSignal<Awaited<ReturnType<typeof listAgents>>>([])
      const [running, setRunning] = createSignal(new Set<string>())
      const [activity, setActivity] = createSignal(new Map<string, number>())
      const [logs, setLogs] = createSignal(new Map<string, Activity>())
      const [stream, setStream] = createSignal("")
      const [selected, select] = createSignal<string>()
      const [now, setNow] = createSignal(Date.now())
      const [failed, setFailed] = createSignal(false)
      const [loaded, setLoaded] = createSignal(false)
      const board = createMemo(() => summarize(sessions(),
        id => running().has(id) || data.session.status(id) === "running",
        id => data.session.permission.list(id)?.length,
        id => data.session.form.list(id)?.length,
        activity()))
      const all = () => [...board().active, ...board().past]
      const pending = new Set<string>()
      let disposed = false
      let loading = false
      let timer: ReturnType<typeof setTimeout>
      let queued = false

      async function messages(id: string, detail = false) {
        if (pending.has(id)) return
        pending.add(id)
        try {
          const result = await client.message.list({ sessionID: id, order: "desc", limit: detail ? 40 : 5 })
          if (!disposed) {
            const lines = timeline(result.data)
            setLogs(old => new Map(old).set(id, lines))
            if (selected() === id && stream() && lines.some(line => line.text.endsWith(stream().trim()))) {
              setStream("")
            }
          }
        } catch {
          if (!disposed) setLogs(old => new Map(old).set(id, [{ time: Date.now(), text: t("ui.activityFailed") }]))
        } finally {
          pending.delete(id)
          if (!disposed && !detail && selected() === id) void messages(id, true)
        }
      }

      function schedule(delay: number) {
        clearTimeout(timer)
        timer = setTimeout(refresh, delay)
      }
      async function refresh() {
        if (loading) {
          queued = true
          return
        }
        loading = true
        try {
          const root = data.session.get(props.sessionID)
          if (!root) return
          const [list, busy] = await Promise.all([listAgents(client, root), client.session.active()])
          if (disposed) return
          setRunning(new Set(Object.keys(busy.data ?? busy)))
          setSessions(list)
          setLoaded(true)
          setFailed(false)
          const id = selected()
          const visible = new Set(board().active.map(row => row.session.id))
          setLogs(old => new Map([...old].filter(([key]) => key === id || visible.has(key))))
          if (id) void messages(id, true)
          if (expanded()) for (const row of board().active) {
            if (row.session.id !== id) void messages(row.session.id)
          }
        } catch {
          if (!disposed) setFailed(true)
        } finally {
          loading = false
          if (!disposed) schedule(queued ? 250 : !loaded() || board().active.length ? 4000 : 30000)
          queued = false
        }
      }

      const stop = data.listen(({ details }) => {
        const type = details.type
        if (type === "session.created" || type === "session.deleted" || type === "session.archived" ||
            type.startsWith("session.execution.") || type.startsWith("permission.") || type.startsWith("form.")) {
          schedule(250)
        }
        if (type !== "session.tool.called" && type !== "session.tool.progress" &&
            type !== "session.tool.success" && type !== "session.tool.failed" &&
            type !== "session.text.delta" && type !== "session.text.ended" && type !== "session.text.started") return
        const id = details.data.sessionID
        if (!id || !sessions().some(item => item.id === id)) return
        if (selected() === id) {
          if (type === "session.text.started") setStream("")
          if (type === "session.text.delta") setStream(old => (old + details.data.delta).slice(-500))
        }
        const time = Date.now()
        if (time - (activity().get(id) ?? 0) < 750 && (type === "session.text.delta" || type === "session.tool.progress")) return
        setActivity(old => new Map(old).set(id, time))
        if (selected() === id) void messages(id, true)
        else if (expanded() && board().active.some(row => row.session.id === id)) void messages(id)
      })
      const clock = setInterval(() => setNow(Date.now()), 1000)
      onCleanup(() => {
        disposed = true
        stop()
        clearTimeout(timer)
        clearInterval(clock)
      })
      void refresh()

      function duration(row: Row) {
        const { time } = row.session
        return row.live ? elapsed(now() - (time.busy ?? time.created))
          : t("ui.ago", { time: elapsed(now() - (time.idle ?? time.updated)) })
      }

      function detail(initial: Row) {
        const id = initial.session.id
        const current = () => all().find(item => item.session.id === id) ?? initial
        select(id)
        setStream("")
        void messages(id, true)
        ui.dialog.show(() => (
          <box paddingX={2} paddingY={1} gap={1}>
            <text fg={states[current().state][2]}><b>{`${states[current().state][0]} ${name(current())} · ${stateLabel(current().state)}`}</b></text>
            <text fg={text.base} wrapMode="word">{title(current())}</text>
            <text fg={text.muted}>{`${current().session.model?.id ?? "—"} · ${duration(current())}`}</text>
            <text fg={text.base}><b>{current().live ? t("ui.liveActivity") : t("ui.recentActivity")}</b></text>
            <scrollbox height={Math.max(4, Math.min(30, context.renderer.height - 18))} focused>
              <Show when={current().live && stream()}>
                <text fg="#60a5fa" wrapMode="word">{stream()}</text>
              </Show>
              <Show when={logs().get(id)?.length} fallback={<text>{logs().has(id) ? t("ui.noActivity") : t("ui.loading")}</text>}>
                <For each={logs().get(id)}>{line =>
                  <text fg={text.base} wrapMode="word">{`${new Date(line.time).toLocaleTimeString("tr-TR")}  ${line.text}\n`}</text>}
                </For>
              </Show>
            </scrollbox>
            <box flexDirection="row" justifyContent="space-between">
              <text fg="#60a5fa" onMouseDown={() => {
                ui.dialog.clear()
                ui.router.navigate({ type: "session", sessionID: id })
              }}>Oturuma git ›</text>
              <text fg={text.muted} onMouseDown={() => ui.dialog.clear()}>Esc · Kapat</text>
            </box>
          </box>
        ), () => {
          select(undefined)
          setStream("")
        })
        ui.dialog.set({ size: "large", centered: true })
      }

      async function browse() {
        const row = await ui.dialog.select({
          title: t("ui.projectAgents"),
          options: all().map(value => ({
            title: `${name(value)} · ${title(value)}`, footer: `${states[value.state][0]} ${stateLabel(value.state)}`, value,
          })),
        })
        if (row && !disposed) detail(row)
      }

      const Group = (props: { label: string; rows: Row[] }) => {
        const [open, setOpen] = createSignal(true)
        return <Show when={props.rows.length}>
          <text fg={text.muted} onMouseDown={() => setOpen(v => !v)}>
            {`${open() ? "▾" : "▸"} ${props.label} (${props.rows.length})`}
          </text>
          <Show when={open()}>
            <For each={props.rows}>{row =>
              <box flexShrink={0} onMouseDown={() => detail(row)}>
                <text height={1} truncate fg={states[row.state][2]}>
                  {`${states[row.state][0]} ${stateLabel(row.state)} · ${name(row)} · ${duration(row)}`}
                </text>
                <text height={1} truncate fg={text.muted}>
                  {`  ${title(row)}${row.live && logs().get(row.session.id)?.[0]?.text ? ` · ${logs().get(row.session.id)?.[0]?.text.replace(/\s+/g, " ")}` : ""}`}
                </text>
              </box>}
            </For>
          </Show>
        </Show>
      }

      return <box flexShrink={0}>
        <text fg={text.base} onMouseDown={() => {
          if (!expanded()) schedule(0)
          toggle(v => !v)
        }}>
          <b>{`${expanded() ? "▾" : "▸"} ${t("ui.header", { active: board().active.length, past: board().past.length })}`}</b>
        </text>
        <Show when={expanded()}>
          <text fg={text.muted} onMouseDown={() => setLegendOpen(v => !v)}>
            {`${legendOpen() ? "▾" : "▸"} Durum renkleri`}
          </text>
          <Show when={legendOpen()}>
            <For each={Object.values(states)}>{state =>
              <text fg={state[2]} wrapMode="word">{`${state[0]} ${state[1]}`}</text>}
            </For>
          </Show>
          <Show when={failed()}><text fg="#fb923c">{t("ui.updateFailed")}</text></Show>
          <Show when={loaded() && !all().length}><text fg={text.muted}>{t("ui.noSubagents")}</text></Show>
          <Group label="Aktif" rows={board().active} />
          <Group label="Son oturumlar" rows={board().past.slice(0, 3)} />
          <Show when={all().length}>
            <text fg="#60a5fa" onMouseDown={() => void browse()}>{t("ui.allAgents", { count: all().length })}</text>
          </Show>
        </Show>
      </box>
    }
    return context.ui.slot({
      append: "sidebar.content",
      render: ({ sessionID }) => <Show keyed when={sessionID}>{id => <Agents sessionID={id} />}</Show>,
    })
  },
})
