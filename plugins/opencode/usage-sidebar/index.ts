import { Plugin } from "@opencode/plugin"
import { sharedClaudeUsage } from "./claude-live.ts"
import { usage } from "./rpc.ts"
import { projectSavings } from "./savings.ts"
import { fromHeaders, fromUsage, type Window } from "./usage.ts"
import { t } from "./i18n.js"

export default Plugin.define({
  id: "local.codex-usage",
  async setup(ctx) {
    let last: { id: string; windows: Window[] } | undefined
    async function active() {
      const connection = await ctx.integration.connection.active("openai")
      if (connection?.type !== "credential" || connection.method !== "oauth") return
      const value = await ctx.integration.connection.resolve(connection)
      if (value?.type === "oauth") return { id: connection.id, value }
    }

    await ctx.session.hook("http.response", async event => {
      if (event.model.providerID !== "openai") return
      const windows = fromHeaders(event.response.headers)
      if (!windows.length) return
      // Never let a quota lookup interrupt a model response.
      const account = await active().catch(() => undefined)
      if (account && event.request.headers.get("authorization") === `Bearer ${account.value.access}`) {
        last = { id: account.id, windows }
      }
    })

    await ctx.rpc.register(usage, {
      claude: () => sharedClaudeUsage(),
      savings: () => projectSavings(ctx.location.directory),
      async read(_, call) {
        const account = await active()
        if (!account) return { windows: [], notice: t("notice.noChatgpt") }
        const { id, value } = account
        if (last?.id !== id) last = undefined
        const windows = last?.windows.filter(w => w.reset > Date.now()) ?? []
        if (value.methodID === "chatgpt-token-sharing") {
          return windows.length ? { windows } : { windows, notice: t("notice.notShared") }
        }
        const headers = new Headers({ Authorization: `Bearer ${value.access}` })
        const accountId = value.metadata?.accountId
        if (typeof accountId === "string") headers.set("ChatGPT-Account-Id", accountId)
        const response = await fetch("https://chatgpt.com/backend-api/wham/usage", {
          headers, redirect: "error", signal: AbortSignal.any([call.signal, AbortSignal.timeout(8000)]),
        })
        if (response.ok) {
          const snapshot = fromUsage(await response.json())
          if (snapshot.windows.length) return snapshot
        }
        return windows.length ? { windows } : { windows, notice: t("notice.unavailable") }
      },
    })
  },
})
