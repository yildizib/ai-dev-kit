import { Plugin } from "@opencode/plugin/tui"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { detailText, markOf, readBoard, rowText } from "./board.ts"
import type { Board } from "./board.ts"
import { t } from "./i18n.js"

const COLOR = { in_progress: "#60a5fa", blocked: "#fb923c", completed: "#4ade80" } as const

export default Plugin.define({
  id: "local.tasks-sidebar",
  setup(context) {
    const Tasks = (props: { cwd: string }) => {
      const [board, setBoard] = createSignal<Board>()
      const [error, setError] = createSignal(false)
      const [expanded, setExpanded] = createSignal(true)
      // The file is small and local: read it every few seconds, so what the AI writes shows up without a restart.
      const refresh = () => {
        try {
          setBoard(readBoard(props.cwd))
          setError(false)
        } catch {
          setError(true)
        }
      }
      refresh()
      const timer = setInterval(refresh, 3000)
      onCleanup(() => clearInterval(timer))

      async function browse() {
        const data = board()
        if (!data?.all.length) return
        const task = await context.ui.dialog.select({
          title: t("ui.pickTitle"),
          options: data.all.map(value => ({ title: `${markOf(value.status)} ${value.id} ${value.title}`, footer: t(`status.${value.status}`), value })),
        })
        if (!task) return
        await new Promise<void>(resolve => {
          context.ui.dialog.show(() => {
            const dimensions = useTerminalDimensions()
            return (
              <box paddingX={1}>
                <text height={1} truncate fg={context.theme.text.base}><b>{task.id}</b></text>
                <scrollbox height={Math.max(0, dimensions().height - 4)} focused>
                  <text fg={context.theme.text.base} wrapMode="word">{detailText(task)}</text>
                </scrollbox>
                <text height={1} truncate fg={context.theme.text.muted} onMouseDown={() => context.ui.dialog.clear()}>{t("ui.close")}</text>
              </box>
            )
          }, resolve)
          context.ui.dialog.set({ size: "large", centered: true })
        })
      }

      return (
        <box flexShrink={0}>
          <text fg={context.theme.text.base} onMouseDown={() => setExpanded(open => !open)}>
            <b>{expanded() ? `▾ ${t("ui.title")}` : `▸ ${t("ui.title")}`}</b>
            <Show when={!!board()?.total}>{` (${board()?.done}/${board()?.total}, %${board()?.percent})`}</Show>
          </text>
          <Show when={expanded()}>
            <Show when={error()}><text fg="#fb923c" wrapMode="word">{t("ui.broken")}</text></Show>
            <Show when={!error() && board() && !board()?.all.length}>
              <text fg={context.theme.text.muted} wrapMode="word">{t("ui.none")}</text>
            </Show>
            <Show when={!!board()?.total}>
              <text fg="#4ade80">{`${"━".repeat(Math.round((board()?.percent ?? 0) / 10))}${"─".repeat(10 - Math.round((board()?.percent ?? 0) / 10))} %${board()?.percent}`}</text>
            </Show>
            <For each={board()?.preview ?? []}>
              {task => (
                <text height={1} truncate fg={COLOR[task.status as keyof typeof COLOR] ?? context.theme.text.base} onMouseDown={() => void browse()}>
                  {rowText(task)}
                </text>
              )}
            </For>
            <Show when={(board()?.all.length ?? 0) > (board()?.preview.length ?? 0)}>
              <text onMouseDown={() => void browse()}>{t("ui.all", { count: board()?.all.length ?? 0 })}</text>
            </Show>
          </Show>
        </box>
      )
    }
    return context.ui.slot({
      append: "sidebar.content",
      render: ({ sessionID }) => (
        <Show keyed when={context.data.session.get(sessionID)?.location?.directory ?? context.location?.directory}>
          {cwd => <Tasks cwd={cwd} />}
        </Show>
      ),
    })
  },
})
