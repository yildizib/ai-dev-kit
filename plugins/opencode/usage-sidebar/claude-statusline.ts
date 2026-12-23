import { execFileSync } from "node:child_process"
import { json } from "node:stream/consumers"
import { saveClaudeUsage } from "./claude.ts"
import { statusDirectory, statusLine, type StatusInput } from "./claude-line.ts"
import { t } from "./i18n.js"

/** The current git branch of the folder, or nothing when it is not a repository (or git is slow or missing). */
function gitBranch(directory: string | undefined) {
  if (!directory) return undefined
  try {
    return execFileSync("git", ["-C", directory, "branch", "--show-current"], { encoding: "utf8", timeout: 500, stdio: ["ignore", "pipe", "ignore"] }).trim()
  } catch {
    return undefined
  }
}

try {
  const input = await json(process.stdin) as StatusInput
  // Keep the quota for the OpenCode sidebar, then print the line Claude Code shows.
  await saveClaudeUsage(input.rate_limits).catch(() => console.error(t("statusline.saveFailed")))
  console.log(statusLine(input, gitBranch(statusDirectory(input))))
} catch {
  console.error(t("statusline.saveFailed"))
  process.exitCode = 1
}
