import { json } from "node:stream/consumers"
import { saveClaudeUsage } from "./claude.ts"

try {
  const input = await json(process.stdin) as { rate_limits?: unknown }
  await saveClaudeUsage(input.rate_limits)
} catch {
  console.error("Claude kotası kaydedilemedi")
  process.exitCode = 1
}
