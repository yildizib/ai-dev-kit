import { Plugin } from "@opencode/plugin/tui"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { t } from "./i18n.js"
import { fold, loadMemory } from "./memory.js"

type Library = Awaited<ReturnType<typeof loadMemory>>
type Group = Library["groups"][number]
type Note = Group["items"][number]

const colors = {
  decisions: "#c084fc",
  learned: "#facc15",
  technical: "#60a5fa",
  troubleshooting: "#fb923c",
}
type Category = keyof typeof colors

export default Plugin.define({
  id: "local.project-memory",
  setup(context) {
    const dialog = context.ui.dialog

    function read(title: string, info: string, body: string) {
      dialog.show(() => (
        <box paddingX={2} paddingY={1} gap={1}>
          <text fg={context.theme.text.base}><b>{title}</b></text>
          <text fg={context.theme.text.muted} wrapMode="word">{info}</text>
          <scrollbox height={Math.max(4, Math.min(34, context.renderer.height - 14))} focused>
            <text fg={context.theme.text.base} wrapMode="word">{body || t("ui.noContent")}</text>
          </scrollbox>
          <text fg={context.theme.text.muted} onMouseDown={() => dialog.clear()}>Esc · Kapat</text>
        </box>
      ))
      dialog.set({ size: "large", centered: true })
    }

    function detail(note: Note) {
      const date = new Date(note.updated).toLocaleDateString("tr-TR")
      const meta = [note.project, t(`category.${note.category}`), note.source, date].join(" · ")
      read(note.title, [meta, note.path, note.tags].filter(Boolean).join("\n"), note.body)
    }

    async function search(notes: Note[], title = t("ui.searchTitle")) {
      const note = await dialog.select({
        title,
        placeholder: t("ui.searchPlaceholder"),
        options: notes.map(value => ({ title: value.title, footer: value.project, value })),
        search(query, options) {
          const phrase = fold(query).trim()
          return options.filter(({ value }) => value.search.includes(phrase))
        },
      })
      if (note) detail(note)
    }

    const Section = (props: { name: Category; notes: Note[] }) => {
      const [open, toggle] = createSignal(false)
      return <box flexShrink={0}>
        <text height={1} truncate fg={colors[props.name]} onMouseDown={() => toggle(v => !v)}>
          {`  ${open() ? "▾" : "▸"} ${t(`category.${props.name}`)} (${props.notes.length})`}
        </text>
        <Show when={open()}>
          <For each={props.notes}>{note =>
            <text height={1} truncate fg={context.theme.text.base} onMouseDown={() => detail(note)}>
              {`    · ${note.title}`}
            </text>}
          </For>
        </Show>
      </box>
    }

    const Project = (props: { group: Group; active: boolean }) => {
      const [open, toggle] = createSignal(props.active)
      const sections = (Object.keys(colors) as Category[]).map(name => ({
        name, notes: props.group.items.filter(note => note.category === name),
      })).filter(section => section.notes.length)
      return <box flexShrink={0}>
        <text height={1} truncate fg={props.active ? "#4ade80" : context.theme.text.base}
          onMouseDown={() => toggle(v => !v)}>
          {`${open() ? "▾" : "▸"} ${props.group.name} (${props.group.items.length})`}
        </text>
        <Show when={open()}>
          <Show when={!sections.length}><text fg={context.theme.text.muted}>{t("ui.noEntries")}</text></Show>
          <For each={sections}>{section => <Section name={section.name} notes={section.notes} />}</For>
        </Show>
      </box>
    }

    const Memory = (props: { directory: string; sessionID: string }) => {
      const [open, toggle] = createSignal(false)
      const [library, setLibrary] = createSignal<Library>()
      const [error, setError] = createSignal(false)
      const notes = createMemo(() => library()?.groups.flatMap(group => group.items) ?? [])
      let disposed = false
      let request = 0
      let timer: ReturnType<typeof setTimeout> | undefined
      onCleanup(() => {
        disposed = true
        request++
        clearTimeout(timer)
      })
      async function load() {
        const current = ++request
        try {
          const result = await loadMemory(props.directory)
          if (!disposed && current === request) {
            setLibrary(previous => JSON.stringify(previous) === JSON.stringify(result) ? previous : result)
            setError(false)
          }
        } catch {
          if (!disposed && current === request) setError(true)
        } finally {
          if (!disposed && current === request && open()) {
            clearTimeout(timer)
            timer = setTimeout(() => void load(), 10000)
          }
        }
      }
      void load()

      async function history() {
        const session = context.data.session.get(props.sessionID)
        const project = library()?.project
        if (!session || !project) return
        const result = await context.client.session.list({
          directory: props.directory, archived: false, parentID: null, limit: 100,
        }).catch(() => undefined)
        if (disposed) return
        if (!result) {
          await dialog.alert({ title: "OpenCode", message: t("ui.sessionListFailed") })
          return
        }
        const sessions = result.data.filter(item => item.id !== session.id && item.projectID === session.projectID)
        if (!sessions.length) {
          await dialog.alert({ title: "OpenCode", message: t("ui.noOtherSessions") })
          return
        }
        const selected = await dialog.select({
          title: t("ui.sessionHistory"),
          options: sessions.map(item => ({ title: item.title || item.id, value: item })),
        })
        if (!selected || disposed) return
        const id = selected.id
        try {
          await context.data.session.message.sync(id)
          const messages = context.data.session.message.list(id).flatMap(message => {
            if (message.type === "user") return [`Sen\n${message.text}`]
            if (message.type !== "assistant") return []
            const text = message.content.filter(part => part.type === "text").map(part => part.text).join("\n")
            return text ? [`OpenCode\n${text}`] : []
          })
          if (!disposed) read(selected.title || id, project.name, messages.join("\n\n"))
        } catch {
          if (!disposed) await dialog.alert({ title: "OpenCode", message: t("ui.sessionFailed") })
        }
      }

      return <box flexShrink={0}>
        <text fg={context.theme.text.base} onMouseDown={() => {
          if (!open()) {
            void load()
          } else {
            request++
            clearTimeout(timer)
          }
          toggle(v => !v)
        }}>
          <b>{`${open() ? "▾" : "▸"} Memory (${library() ? notes().length : error() ? "!" : "…"})`}</b>
        </text>
        <Show when={open()}>
          <Show when={error()}><text fg="#fb923c">{t("ui.memoryFailed")}</text></Show>
          <Show when={library()}>{data => <>
            <For each={data().groups}>{(group, index) =>
              <Project group={group} active={index() === 0} />}
            </For>
            <Show when={notes().length}>
              <text fg="#60a5fa" onMouseDown={() => void search(notes())}>{t("ui.searchAll")}</text>
            </Show>
            <text fg={context.theme.text.muted} onMouseDown={() => void history()}>{t("ui.sessions")}</text>
            <For each={data().errors}>{message => <text fg="#fb923c">{message}</text>}</For>
          </>}</Show>
        </Show>
      </box>
    }

    return context.ui.slot({
      append: "sidebar.content",
      render: ({ sessionID }) => {
        const directory = () => {
          const session = context.data.session.get(sessionID)
          return session?.location?.directory ?? (session && "directory" in session
            ? String(session.directory) : context.location?.directory)
        }
        return <Show keyed when={directory()}>{dir => <Memory directory={dir} sessionID={sessionID} />}</Show>
      },
    })
  },
})
