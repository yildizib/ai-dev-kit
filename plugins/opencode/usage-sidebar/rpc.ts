import { Rpc } from "@opencode/plugin/rpc"

const quota = {
  input: { type: "object", properties: {}, additionalProperties: false },
  output: {
    type: "object",
    properties: {
      windows: { type: "array", items: { type: "object" } },
      plan: { type: "string" },
      reportedAt: { type: "number" },
      notice: { type: "string" },
    },
    required: ["windows"],
    additionalProperties: false,
  },
} as const

export const usage = Rpc.define({
  id: "local-codex-usage",
  events: {},
  methods: {
    savings: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          rtk: { type: ["number", "null"] },
          context: { type: ["number", "null"] },
          estimatedPercent: { type: ["number", "null"] },
          savedTokens: { type: ["number", "null"] },
        },
        required: ["rtk", "context", "estimatedPercent", "savedTokens"],
        additionalProperties: false,
      },
    },
    read: quota,
    claude: quota,
  },
})
