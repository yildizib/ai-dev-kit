import type { Plugin } from "@opencode/plugin/tui"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { listBranches, loadDiff } from "./git-diff.js"
import { t } from "./i18n.js"

const modes = [
  { value: "working", key: "1" },
  { value: "committed", key: "2" },
  { value: "branch", key: "3" },
] as const

export type DiffMode = typeof modes[number]["value"]
export const diffRoute = "worktree-comparison"

type DiffFile = {
  file: string
  patch: string
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
  more?: boolean
}
type PatchLine = { text: string; old?: number; next?: number; kind: "meta" | "hunkHeader" | "context" | "added" | "removed" }

function patchLines(patch: string): PatchLine[] {
  let old = 0
  let next = 0
  let inHunk = false
  return patch.replace(/\n$/, "").split("\n").map(text => {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (header) {
      old = Number(header[1])
      next = Number(header[2])
      inHunk = true
      return { text, kind: "hunkHeader" }
    } else if (inHunk) {
      if (text.startsWith("+")) return { text, next: next++, kind: "added" }
      if (text.startsWith("-")) return { text, old: old++, kind: "removed" }
      if (text.startsWith(" ")) return { text, old: old++, next: next++, kind: "context" }
    }
    return { text, kind: "meta" }
  })
}

export function DiffView(props: {
  context: Plugin.Context
  directory: string
  branch: string
  initialMode: DiffMode
  initialBase?: string
  sessionID: string
}) {
  const { theme, ui, keymap } = props.context
  const [mode, setMode] = createSignal(props.initialMode)
  const [base, setBase] = createSignal(props.initialBase)
  const [files, setFiles] = createSignal<DiffFile[]>()
  const [failed, setFailed] = createSignal(false)
  const [selected, setSelected] = createSignal<string>()
  const [revision, setRevision] = createSignal(0)
  const controller = new AbortController()
  let choosingBase = false
  onCleanup(() => controller.abort())

  const file = createMemo(() => files()?.find(item => item.file === selected()) ?? files()?.[0])
  const comparison = () => mode() === "working" ? "HEAD" : base()
  const summary = createMemo(() => files()?.reduce((total, item) => ({
    additions: total.additions + item.additions,
    deletions: total.deletions + item.deletions,
  }), { additions: 0, deletions: 0 }))

  createEffect(() => {
    const scope = mode()
    const ref = comparison()
    revision()
    setFiles(undefined)
    setFailed(false)
    if (!ref) return
    const request = new AbortController()
    onCleanup(() => request.abort())
    void loadDiff(props.directory, scope, ref, request.signal).then(result => {
      if (!request.signal.aborted) setFiles(result as DiffFile[])
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true)
    })
  })

  function close() {
    ui.router.navigate({ type: "session", sessionID: props.sessionID })
  }

  async function chooseBase() {
    if (choosingBase) return
    choosingBase = true
    try {
      const branches: string[] = await listBranches(props.directory, controller.signal)
      if (controller.signal.aborted) return
      const value = await ui.dialog.select({
        title: t("diff.chooseBase"),
        current: comparison()?.replace(/^refs\/heads\//, "") ?? "HEAD",
        options: [
          { title: "HEAD", value: "HEAD", description: t("diff.headDescription") },
          ...branches.map(branch => ({ title: branch, value: branch })),
        ],
      })
      if (value !== undefined && !controller.signal.aborted) {
        if (value === "HEAD") {
          setMode("working")
        } else {
          setBase(value)
          if (mode() === "working") setMode("branch")
        }
      }
    } catch {
      if (!controller.signal.aborted) ui.toast.show({ message: t("diff.baseFailed"), variant: "error" })
    } finally {
      choosingBase = false
    }
  }

  async function chooseFile() {
    const value = await ui.dialog.select({
      title: t("diff.changedFiles"),
      current: file()?.file,
      options: (files() ?? []).map(item => ({
        title: item.file,
        value: item.file,
        description: `+${item.additions} −${item.deletions}`,
      })),
    })
    if (value !== undefined && !controller.signal.aborted) setSelected(value)
  }

  const footerActions = [
    { id: "base", key: "b", title: t("footer.base"), run: chooseBase },
    { id: "files", key: "f", title: t("footer.file"), run: chooseFile, enabled: () => !!files()?.length },
    { id: "reload", key: "r", title: t("footer.reload"), run: () => { setRevision(value => value + 1) } },
    { id: "close", key: "Esc", bind: "escape", title: t("footer.close"), run: close },
  ]

  keymap.layer(() => ({
    priority: 10,
    commands: [
      ...modes.map(option => ({
        id: `worktree-comparison.${option.value}`,
        bind: option.key,
        run: () => setMode(option.value),
      })),
      ...footerActions.map(action => ({
        id: `worktree-comparison.${action.id}`,
        bind: action.bind ?? action.key,
        enabled: action.enabled,
        run: action.run,
      })),
    ],
  }))

  return <box position="absolute" zIndex={2500} left={0} top={0} width="100%" height="100%" backgroundColor={theme.background.base}>
    <box paddingX={1} flexShrink={0}>
      <text fg={theme.text.base} truncate><b>{props.branch}</b>{` · ${props.directory}`}</text>
      <text fg={theme.text.muted} truncate>
        {`${comparison()?.replace(/^refs\/heads\//, "") ?? t("diff.noBase")} → ${mode() === "committed" ? `${props.branch} (HEAD)` : t("diff.workingTree")}`}
        <Show when={summary()}>{total => ` · ${t("diff.fileCount", { count: files()?.length })} · +${total().additions} −${total().deletions}`}</Show>
      </text>
      <box flexDirection="row" gap={2}>
        <For each={modes}>{option =>
          <text fg={option.value === mode() ? "#60a5fa" : theme.text.muted} selectable={false}
            onMouseUp={event => { if (event.button === 0) setMode(option.value) }}>
            {`${option.key} ${option.value === mode() ? `[${t(`mode.${option.value}`)}]` : t(`mode.${option.value}`)}`}
          </text>}
        </For>
        <text fg="#60a5fa" selectable={false} onMouseUp={event => { if (event.button === 0) void chooseBase() }}>
          {t("diff.pickBase")}
        </text>
      </box>
      <Show when={files()?.length}>
        <text fg="#60a5fa" selectable={false} truncate onMouseUp={event => { if (event.button === 0) void chooseFile() }}>
          {`Dosyalar › ${file()?.file} · +${file()?.additions} −${file()?.deletions}`}
        </text>
      </Show>
    </box>
    <Show when={file()} keyed fallback={<box flexGrow={1} paddingX={1}>
      <text fg={theme.text.muted}>{failed() ? t("diff.loadFailed")
        : !comparison() ? t("diff.pickBaseHint")
        : files() ? t("diff.noFileDiff") : t("diff.loading")}</text>
    </box>}>{item => {
      const lines = patchLines(item.patch)
      const width = String(lines.reduce((largest, line) => Math.max(largest, line.old ?? 0, line.next ?? 0), 1)).length
      const numbers = (line: PatchLine) => `${String(line.old ?? "").padStart(width)} ${String(line.next ?? "").padStart(width)} │ `
      return <scrollbox flexGrow={1} minHeight={0} paddingX={1} scrollX focused>
        <Show when={item.patch} fallback={<text fg={theme.text.muted}>{t("diff.noTextDiff")}</text>}>
          <For each={lines}>{line =>
            <text fg={line.kind === "meta" ? theme.text.muted : theme.diff.text[line.kind]}
              bg={line.kind === "added" || line.kind === "removed" ? theme.diff.background[line.kind] : undefined}
              wrapMode="none">{numbers(line) + line.text}</text>}
          </For>
        </Show>
        <Show when={item.more}><text fg={theme.text.muted}>{t("diff.truncated")}</text></Show>
      </scrollbox>
    }}</Show>
    <box flexDirection="row" flexWrap="wrap" gap={1} flexShrink={0}
      border={["top"]} borderColor={theme.border.base} backgroundColor={theme.background.raised.base}>
      <For each={footerActions}>{action =>
        <box paddingX={1} marginLeft={action.id === "close" ? "auto" : 0}
          onMouseUp={event => {
            if (event.button === 0 && action.enabled?.() !== false) void action.run()
          }}>
          <text fg={action.enabled?.() === false ? theme.text.muted : theme.text.base} selectable={false}>
            <b>{action.key}</b>{` ${action.title}`}
          </text>
        </box>}
      </For>
    </box>
  </box>
}
