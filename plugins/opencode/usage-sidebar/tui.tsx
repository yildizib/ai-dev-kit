import { Plugin } from "@opencode/plugin/tui"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { usage } from "./rpc.ts"
import { contextStats, countdown, percent, sessionUsage, tokens, weeklyMeter, type Snapshot } from "./usage.ts"
import type { Savings } from "./savings.ts"
import { lang, t } from "./i18n.js"

export default Plugin.define({
  id: "local.codex-usage-sidebar",
  setup(context) {
    const text = context.theme.text
    const api = context.client.rpc(usage)
    const Panel = (props: { sessionID: string; directory: string }) => {
      const options = { location: { directory: props.directory } }
      const [quotaOpen, setQuotaOpen] = createSignal(true)
      const [claudeOpen, setClaudeOpen] = createSignal(true)
      const [claude, setClaude] = createSignal<Snapshot>()
      const [tokensOpen, setTokensOpen] = createSignal(false)
      const [savingsOpen, setSavingsOpen] = createSignal(false)
      const [analysisOpen, setAnalysisOpen] = createSignal(false)
      const [stats, setStats] = createSignal<ReturnType<typeof contextStats>>()
      const needsStats = () => savingsOpen() || analysisOpen()
      const canRefresh = () => quotaOpen() || claudeOpen() || needsStats()
      const [savings, setSavings] = createSignal<Savings>()
      const [snapshot, setSnapshot] = createSignal<Snapshot>()
      const [busy, setBusy] = createSignal(false)
      const [now, setNow] = createSignal(Date.now())
      const totals = createMemo(() => sessionUsage(context.data.session.message.list(props.sessionID)))
      async function refreshClaude() {
        try {
          setClaude(await api.claude({}, options) as Snapshot)
        } catch {
          setClaude({ windows: [], notice: t("notice.claudeUnreadable") })
        }
        setNow(Date.now())
      }
      async function refresh() {
        if (busy()) return
        setBusy(true)
        try {
          await Promise.all([
            claudeOpen() && refreshClaude(),
            quotaOpen() && api.read({}, options).then(data => setSnapshot(data as Snapshot))
              .catch(() => setSnapshot({ windows: [], notice: t("notice.serviceUnreachable") })),
            savingsOpen() && api.savings({}, options).then(data => setSavings(data as Savings))
              .catch(() => setSavings(undefined)),
            needsStats() && context.client.experimental.session.contextUsage({
              sessionID: props.sessionID, includeText: false, topItems: 1,
            }).then(data => setStats(contextStats(data))).catch(() => setStats(undefined)),
          ])
        } finally {
          setNow(Date.now())
          setBusy(false)
        }
      }
      void refresh()
      const timer = setInterval(() => { if (canRefresh()) void refresh() }, 60000)
      onCleanup(() => clearInterval(timer))
      const Heading = (p: { title: string; open: boolean; toggle: () => void }) =>
        <text fg={text.base} height={1} truncate onMouseDown={p.toggle}>
          <b>{`${p.open ? "▾" : "▸"} ${p.title}`}</b>
        </text>
      const Row = (p: { label: string; value: string }) =>
        <box flexDirection="row" justifyContent="space-between" height={1}>
          <text fg={text.muted}>{`  ${p.label}`}</text>
          <text fg={text.base}>{p.value}</text>
        </box>
      const Quota = (p: { data?: Snapshot }) =>
        <>
          <Show when={p.data?.plan}>{plan =>
            <text fg={text.muted}>{`  ${plan() === "prolite" ? "Pro Lite" : plan()}`}</text>}
          </Show>
          <For each={p.data?.windows}>{w => {
            const weekly = w.minutes === 10080 ? weeklyMeter(w.remaining) : undefined
            const filled = Math.round(w.remaining / 10)
            return <>
              <text fg={weekly?.color ?? (w.remaining < 20 ? "#f87171" : w.remaining < 50 ? "#facc15" : "#4ade80")}>
                {`  ${weekly ? t("quota.weekly") : t("quota.fiveHours").padEnd(7)} ${weekly?.bar ?? "█".repeat(filled) + "░".repeat(10 - filled)} ${t("quota.left", { value: w.remaining })}`}
              </text>
              <text fg={text.muted}>{t("quota.reset", { time: countdown(w.reset - now()) })}</text>
            </>
          }}</For>
          <Show when={p.data?.reportedAt}>{time =>
            <text fg={text.muted}>{t("quota.reported", { time: new Date(time()).toLocaleString(lang, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) })}</text>}
          </Show>
          <Show when={p.data?.notice}>{notice => <text fg={text.muted}>{notice()}</text>}</Show>
        </>
      return <box flexShrink={0}>
        <Heading title="ChatGPT / Codex" open={quotaOpen()} toggle={() => { if (setQuotaOpen(!quotaOpen())) void refresh() }} />
        <Show when={quotaOpen()}>
          <Quota data={snapshot()} />
        </Show>
        <Heading title="Claude" open={claudeOpen()} toggle={() => { if (setClaudeOpen(!claudeOpen())) void refreshClaude() }} />
        <Show when={claudeOpen()}>
          <Quota data={claude()} />
        </Show>
        <Heading title={t("heading.tokens")} open={tokensOpen()} toggle={() => setTokensOpen(!tokensOpen())} />
        <Show when={tokensOpen()}>
          <Row label="Input" value={tokens(totals().input)} />
          <Row label="Output" value={tokens(totals().output)} />
          <Row label="Cache Read" value={tokens(totals().cache)} />
        </Show>
        <Heading title={t("heading.savings")} open={savingsOpen()} toggle={() => { if (setSavingsOpen(!savingsOpen())) void refresh() }} />
        <Show when={savingsOpen()}>
          <Row label="RTK" value={percent(savings()?.rtk)} />
          <Row label="Context Mode" value={percent(savings()?.context)} />
          <Row label="Cache Hit" value={percent(stats()?.hit)} />
          <Row label="Compaction" value={String(stats()?.compactions ?? "—")} />
          <text fg={text.muted} height={1} truncate>{"  " + "─".repeat(25)}</text>
          <Row label={t("row.estimatedSavings")} value={percent(savings()?.estimatedPercent)} />
          <Row label={t("row.savedTokens")} value={tokens(savings()?.savedTokens)} />
        </Show>
        <Heading title={t("heading.analysis")} open={analysisOpen()} toggle={() => {
          if (setAnalysisOpen(!analysisOpen()) && !savingsOpen()) void refresh()
        }} />
        <Show when={analysisOpen()}>
          <For each={stats()?.rows} fallback={<text fg={text.muted}>{busy() ? t("ui.loading") : t("ui.noData")}</text>}>
            {row => <Row label={row.label} value={row.value} />}
          </For>
        </Show>
        <Show when={canRefresh()}>
          <text fg={text.muted} onMouseDown={() => void refresh()}>
            {busy() ? t("ui.refreshing") : t("ui.refresh", { time: new Date(now()).toLocaleTimeString(lang) })}
          </text>
        </Show>
      </box>
    }
    return context.ui.slot({
      append: "sidebar.content",
      render: ({ sessionID }) => <Show keyed when={sessionID}>{id =>
        <Show keyed when={context.data.session.get(id)?.location?.directory ?? context.location?.directory}>
          {directory => <Panel sessionID={id} directory={directory} />}
        </Show>}
      </Show>,
    })
  },
})
