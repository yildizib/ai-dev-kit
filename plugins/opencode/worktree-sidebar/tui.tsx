import { Plugin } from "@opencode/plugin/tui"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { DiffView, diffRoute, type DiffMode } from "./diff-view"
import { loadDiffSummary } from "./git-diff.js"
import { t } from "./i18n.js"
import { loadWorktrees } from "./worktrees.js"

export default Plugin.define({
  id: "local.worktree-sidebar",
  setup(context) {
    const { data, ui } = context
    const text = context.theme.text

    ui.router.register({
      name: diffRoute,
      render: ({ data: target }) => {
        if (typeof target?.directory !== "string" || typeof target.branch !== "string" ||
          typeof target.sessionID !== "string") return null
        return <DiffView context={context} directory={target.directory} branch={target.branch}
          sessionID={target.sessionID} initialMode={target.mode === "committed" ? "committed" : "working"}
          initialBase={typeof target.base === "string" ? target.base : undefined} />
      },
    })

    async function summarize(directory: string, base: string | undefined, signal: AbortSignal) {
      try {
        return await loadDiffSummary(directory, base ? "committed" : "working", base, signal)
      } catch {
        return undefined
      }
    }

    const Worktrees = (props: { cwd: string; sessionID: string }) => {
      const [open, setOpen] = createSignal(false)
      type Worktree = Awaited<ReturnType<typeof loadWorktrees>>[number]
      type DiffSummary = Awaited<ReturnType<typeof summarize>>
      type WorktreeRow = Worktree & { summary: DiffSummary; branchSummary: DiffSummary }
      const [rows, setRows] = createSignal<WorktreeRow[]>()
      const [failed, setFailed] = createSignal(false)
      const controller = new AbortController()
      let timer: ReturnType<typeof setTimeout>
      let generation = 0
      async function refresh() {
        const current = ++generation
        try {
          const worktrees = await loadWorktrees(props.cwd, controller.signal)
          const { signal } = controller
          const result = await Promise.all(worktrees.map(async worktree => {
            const [summary, branchSummary] = await Promise.all([
              summarize(worktree.path, undefined, signal),
              worktree.commits && worktree.base ? summarize(worktree.path, `refs/heads/${worktree.base}`, signal) : undefined,
            ])
            return { ...worktree, summary, branchSummary }
          }))
          if (current === generation && !controller.signal.aborted) {
            setRows(result)
            setFailed(false)
          }
        } catch {
          if (current === generation && !controller.signal.aborted) setFailed(true)
        } finally {
          if (current === generation && !controller.signal.aborted && open()) timer = setTimeout(refresh, 60000)
        }
      }
      onCleanup(() => { controller.abort(); clearTimeout(timer) })
      function toggle() {
        const next = !open()
        setOpen(next)
        clearTimeout(timer)
        if (next) void refresh()
        else generation++
      }

      function openDiff(row: WorktreeRow, mode: DiffMode) {
        ui.dialog.clear()
        ui.router.navigate({
          type: "plugin",
          name: diffRoute,
          data: {
            directory: row.path,
            branch: row.branch ?? row.name,
            base: row.base ? `refs/heads/${row.base}` : undefined,
            mode,
            sessionID: props.sessionID,
          },
        })
      }

      const Row = (props: { row: WorktreeRow; all?: boolean }) => <box flexShrink={0}>
        <text fg={props.row.current ? "#4ade80" : text.base} height={1} truncate>
          {`${props.row.current ? "●" : "○"} ${props.row.branch ?? t("tree.detachedHead")}`}
        </text>
        <text fg={text.muted} height={1} truncate>{`  ${props.row.name}${props.row.current ? t("tree.current") : ""}`}</text>
        <Show when={props.row.branchSummary}>{summary =>
          <text fg="#60a5fa" height={1} truncate selectable={false} onMouseUp={event => {
            if (event.button !== 0) return
            event.stopPropagation()
            openDiff(props.row, "committed")
          }}>
            {`  ${summary().files} dosya · +${summary().additions} −${summary().deletions} · ${props.row.commits} commit ›`}
          </text>}
        </Show>
        <Show when={props.row.summary?.files ? props.row.summary : undefined}>{summary =>
          <text fg="#60a5fa" height={1} truncate selectable={false} onMouseUp={event => {
            if (event.button !== 0) return
            event.stopPropagation()
            openDiff(props.row, "working")
          }}>
            {`  ${summary().files} dosya · +${summary().additions} −${summary().deletions} · yerel ›`}
          </text>}
        </Show>
        <Show when={!props.row.summary}>
          <text fg={text.muted} height={1} truncate>{t("tree.diffFailed")}</text>
        </Show>
        <Show when={props.row.details}>{details => <>
          <text fg={text.muted} height={1} truncate>{`  ${details().id} · ${details().title}`}</text>
          <For each={props.all ? details().tasks : details().tasks.slice(0, 2)}>{task =>
            <text fg={text.muted} height={1} truncate>{`  ${task}`}</text>}
          </For>
        </>}</Show>
      </box>
      function browse() {
        ui.dialog.show(() => <box paddingX={1}>
          <text fg={text.base}><b>{t("tree.title")}</b></text>
          <scrollbox height={Math.max(1, context.renderer.height - 6)} focused>
            <For each={rows()}>{row => <Row row={row} all />}</For>
          </scrollbox>
          <text fg={text.muted} onMouseDown={() => ui.dialog.clear()}>Esc · Kapat</text>
        </box>)
        ui.dialog.set({ size: "large", centered: true })
      }
      return <box flexShrink={0}>
        <text fg={text.base} height={1} truncate onMouseDown={toggle}>
          <b>{`${open() ? "▾" : "▸"} ${t("tree.title")}`}</b>
        </text>
        <Show when={open()}>
          <Show when={failed()}><text fg={text.muted} height={1} truncate>{t("tree.gitFailed")}</text></Show>
          <Show when={!failed() && !rows()}><text fg={text.muted}>{t("tree.loading")}</text></Show>
          <Show when={!failed() && rows()?.length === 0}><text fg={text.muted}>{t("tree.none")}</text></Show>
          <For each={failed() ? [] : rows()?.slice(0, 3)}>{row => <Row row={row} />}</For>
          <Show when={!failed() && ((rows()?.length ?? 0) > 3 || rows()?.some(row => (row.details?.tasks.length ?? 0) > 2))}>
            <text fg="#60a5fa" height={1} truncate onMouseDown={browse}>{t("tree.all", { count: rows()?.length })}</text>
          </Show>
        </Show>
      </box>
    }

    return ui.slot({
      append: "sidebar.content",
      render: ({ sessionID }) => <Show keyed when={sessionID}>{id =>
        <Show keyed when={data.session.get(id)?.location?.directory ?? data.session.get(id)?.directory ?? context.location?.directory}>
          {cwd => <Worktrees cwd={cwd} sessionID={id} />}
        </Show>
      }</Show>,
    })
  },
})
