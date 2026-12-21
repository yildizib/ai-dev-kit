import { json } from "node:stream/consumers"
import { saveClaudeUsage } from "./claude.ts"
import { t } from "./i18n.js"

try {
  const input = await json(process.stdin) as { rate_limits?: unknown }
  await saveClaudeUsage(input.rate_limits)
} catch {
  console.error(t("statusline.saveFailed"))
  process.exitCode = 1
}
