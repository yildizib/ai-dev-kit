import { Plugin } from "@opencode/plugin/tui"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { activationTarget, enableBeads, loadBoard, loadDetails } from "./beads.js"

type BoardData = NonNullable<Awaited<ReturnType<typeof loadBoard>>>

export default Plugin.define({
  id: "local.beads-sidebar",
  setup(context) {
    const Board = (props: { cwd: string }) => {
      const [board, setBoard] = createSignal<BoardData>()
      const [expanded, setExpanded] = createSignal(false)
      const percent = (data: BoardData) => Math.round(100 * data.done / (data.total || 1))
      const [target, setTarget] = createSignal<Awaited<ReturnType<typeof activationTarget>>>()
      const [error, setError] = createSignal("")
      const [busy, setBusy] = createSignal(false)
      const [enabling, setEnabling] = createSignal(false)
      const [checked, setChecked] = createSignal(false)
      const controller = new AbortController()
      let timer: ReturnType<typeof setTimeout>
      async function refresh(enable = false) {
        if (busy() || controller.signal.aborted) return
        clearTimeout(timer)
        setBusy(true)
        setEnabling(enable)
        const { signal } = controller
        try {
          const current = target()
          if (enable && current) await enableBeads(props.cwd, current.root, signal)
          const next = await loadBoard(props.cwd, signal, board()?.items)
          const pending = next ? undefined : await activationTarget(props.cwd, signal)
          if (signal.aborted) return
          setBoard(next)
          setTarget(pending)
          setError(pending?.existing ? "Mevcut .beads okunamadı" : "")
        } catch {
          if (!signal.aborted) setError(enable ? "Beads etkinleştirilemedi" : "Beads verileri okunamadı")
        } finally {
          if (!signal.aborted) {
            setChecked(true)
            setBusy(false)
            setEnabling(false)
            if (!enable || !error()) timer = setTimeout(() => void refresh(), error() || !board() ? 15000 : 3000)
          }
        }
      }
      onCleanup(() => {
        controller.abort()
        clearTimeout(timer)
      })
      void refresh()

      let showing = false
      async function details(issue: BoardData["items"][number]) {
        if (showing) return
        showing = true
        try {
          const message = await loadDetails(props.cwd, issue, controller.signal)
            .catch(() => "Görev ayrıntıları alınamadı. Liste yenilendiğinde tekrar dene.")
          if (!controller.signal.aborted) await new Promise<void>(resolve => {
            context.ui.dialog.show(() => {
              const dimensions = useTerminalDimensions()
              return (
                <box paddingX={1}>
                  <text height={1} truncate fg={context.theme.text.base}><b>{issue.id}</b></text>
                  <scrollbox height={Math.max(0, dimensions().height - 4)} focused>
                    <text fg={context.theme.text.base} wrapMode="word">{message}</text>
                  </scrollbox>
                  <text height={1} truncate fg={context.theme.text.muted}
                    onMouseDown={() => context.ui.dialog.clear()}>Esc · Kapat</text>
                </box>
              )
            }, resolve)
            context.ui.dialog.set({ size: "large", centered: true })
          })
        } finally {
          showing = false
        }
      }

      async function browse() {
        const data = board()
        if (!data?.items.length) return
        const issue = await context.ui.dialog.select({
          title: "Beads",
          options: data.items.map(value => ({
            title: `${value.mark} ${value.title}`, footer: `${value.category} · P${value.priority}`, value,
          })),
        })
        if (issue) await details(issue)
      }

      return (
        <box flexShrink={0}>
            <text fg={context.theme.text.base} onMouseDown={() => setExpanded(open => !open)}>
              <b>{expanded() ? "▾ Beads" : "▸ Beads"}</b>
              <Show when={!expanded() && board()}>
                {data => ` (${data().items.length}, %${percent(data())})`}
              </Show>
              {error() ? " · Hata" : ""}
            </text>
            <Show when={expanded()}>
              <text height={1} truncate fg={context.theme.text.muted}>
                {board()?.projectName ?? target()?.name ?? props.cwd.split("/").filter(Boolean).pop()}
              </text>
              <Show when={enabling() || !checked()}>
                <text fg={context.theme.text.muted}>{enabling() ? "Etkinleştiriliyor…" : "Kontrol ediliyor…"}</text>
              </Show>
              <Show when={checked() && !enabling()}>
                <Show when={error()}>
                  <text fg="#fb923c">{error()}</text>
                  <text fg="#60a5fa" onMouseDown={() => void refresh(!!target() && !target()?.existing)}>Tekrar dene</text>
                </Show>
                <Show when={!error() && !board()}>
                  <Show when={target()} fallback={<text fg={context.theme.text.muted}>Proje dizini doğrulanamadı</text>}>
                    <Show when={target()?.standalone}>
                      <text fg={context.theme.text.muted} wrapMode="word">Bu klasörde Git deposu da oluşturulur.</text>
                    </Show>
                    <text fg="#60a5fa" onMouseDown={() => void refresh(true)}>+ Beads'i etkinleştir</text>
                  </Show>
                </Show>
              </Show>
            </Show>
            <Show when={expanded() && board()}>{data => {
              const bars = () => Math.round(percent(data()) / 10)
              return <>
                <Show when={data().total > 0}>
                  <text fg="#4ade80">{`${"━".repeat(bars())}${"─".repeat(10 - bars())} %${percent(data())} · ${data().done}/${data().total}`}</text>
                </Show>
                <For each={data().preview}>
                  {issue => <text height={1} truncate fg={issue.color ?? context.theme.text.base}
                    onMouseDown={() => void details(issue)}>{`${issue.mark} - ${issue.title}`}</text>}
                </For>
                <Show when={!data().items.length}><text>Görev yok</text></Show>
                <Show when={data().items.length > data().preview.length}>
                  <text onMouseDown={() => void browse()}>
                    {`Tüm görevler (${data().items.length}) için tıklayın ›`}
                  </text>
                </Show>
              </>
            }}</Show>
        </box>
      )
    }
    return context.ui.slot({
      append: "sidebar.content",
      render: ({ sessionID }) => (
        <Show keyed when={context.data.session.get(sessionID)?.location?.directory ?? context.data.session.get(sessionID)?.directory ?? context.location?.directory}>
          {cwd => <Board cwd={cwd} />}
        </Show>
      ),
    })
  },
})
