/** The one-line status that Claude Code shows under the prompt. Pure: the caller supplies the git branch. */

type Window = { used_percentage?: unknown }
export type StatusInput = {
  model?: { display_name?: unknown }
  context_window?: { used_percentage?: unknown }
  rate_limits?: { five_hour?: Window; seven_day?: Window }
  workspace?: { current_dir?: unknown }
  cwd?: unknown
}

const percent = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? `${Math.round(Math.min(100, Math.max(0, value)))}%` : undefined

/** The folder the session works in, where the git branch is read. */
export function statusDirectory(input: StatusInput): string | undefined {
  const dir = input.workspace?.current_dir ?? input.cwd
  return typeof dir === "string" && dir ? dir : undefined
}

/** "[Opus] ctx 8% | 5h 24% | 7d 41% | main". A part with no data is left out. */
export function statusLine(input: StatusInput, branch?: string): string {
  const model = typeof input.model?.display_name === "string" ? input.model.display_name : undefined
  const parts = [
    model ? `[${model}]` : undefined,
    percent(input.context_window?.used_percentage) && `ctx ${percent(input.context_window?.used_percentage)}`,
    percent(input.rate_limits?.five_hour?.used_percentage) && `5h ${percent(input.rate_limits?.five_hour?.used_percentage)}`,
    percent(input.rate_limits?.seven_day?.used_percentage) && `7d ${percent(input.rate_limits?.seven_day?.used_percentage)}`,
    branch || undefined,
  ].filter((part): part is string => Boolean(part))
  // The model tag reads best joined to the first figure; the rest is separated.
  if (model && parts.length > 1) return `${parts[0]} ${parts.slice(1).join(" | ")}`
  return parts.join(" | ")
}
