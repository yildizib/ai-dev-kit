import { Rpc } from "@opencode/plugin/rpc";

export const manager = Rpc.define({
  id: "opencode-ssh-manager",
  events: {
    changed: {
      schema: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  methods: {
    profiles: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "array", items: { type: "object" } },
    },
    session: {
      input: {
        type: "object",
        properties: {
          action: { type: "string" },
          session: { type: "string" },
          name: { type: "string" },
        },
        required: ["action", "session", "name"],
        additionalProperties: false,
      },
      output: { type: "string" },
    },
  },
});
