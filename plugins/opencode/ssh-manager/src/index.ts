import { Plugin } from "@opencode/plugin";
import { Vault } from "./vault.ts";
import { Pool } from "./pool.ts";
import { execute } from "./ssh.ts";
import { localPath, transfer } from "./transfer.ts";
import { manager } from "./rpc.ts";

const operations = {
  ssh_connect: "Select a saved SSH server for this conversation.",
  ssh_exec:
    "Execute one remote shell command. Each command starts a new shell. For elevated commands set sudo: true and omit the sudo prefix. The manager handles authentication. Never pass passwords.",
  ssh_upload: "SFTP upload a project file to the remote path (overwrites).",
  ssh_download:
    "SFTP download a remote file to a new file in the current project.",
} as const;

export async function register(ctx: Plugin.Context, vault = new Vault()) {
  const pool = new Pool();
  const rpc = await ctx.rpc.register(manager, {
    async profiles() {
      return vault
        .list()
        .map(
          ({ id, name, host, port, username, fingerprint, auth, group }) => ({
            id,
            name,
            host,
            port,
            username,
            fingerprint,
            method: auth.type,
            // RPC output must be JSON: omit the key instead of sending undefined.
            ...(group === undefined ? {} : { group }),
          }),
        );
    },
    async session(input) {
      const { action, session, name } = input as {
        action: string;
        session: string;
        name: string;
      };
      // Grouping changes redraw clients without dropping connections.
      if (action === "refresh") await rpc.events.emit("changed", {});
      else if (action === "invalidate" && name) {
        pool.disconnect(undefined, name);
        await rpc.events.emit("changed", {});
      } else if (!session) throw new Error("Open a conversation first.");
      else if (action === "disconnect") pool.disconnect(session, name);
      else if (action === "use")
        await pool.use(session, vault.get(name), async () => undefined);
      else if (action !== "status") throw new Error("Invalid SSH action.");
      const state = pool.status(session);
      const labels = new Map(
        vault.list().map((p) => [p.name, `#${p.id} · ${p.name}`]),
      );
      const label = (name: string) => labels.get(name) ?? name;
      return `Active: ${state.active ? label(state.active) : "none"} · Connected: ${state.connections.map(label).join(", ") || "none"}`;
    },
  });
  await ctx.tool.transform((editor) => {
    editor.add({
      name: "ssh_list",
      description:
        "List saved SSH servers with stable numeric IDs and aliases. When given a server number, use it directly without asking for an alias.",
      input: { type: "object", properties: {}, additionalProperties: false },
      async execute(_, context) {
        const profiles = vault
          .list()
          .map(({ id, name, group }) => ({ id, name, group }));
        return {
          content: JSON.stringify({
            servers: profiles.map((p) => p.name),
            profiles,
            ...pool.status(context.sessionID),
          }),
        };
      },
    });
    editor.add({
      name: "ssh_disconnect",
      description:
        "Disconnect one SSH server by ID or alias, or all servers in this conversation.",
      input: {
        type: "object",
        properties: { server: { type: "string", minLength: 1 } },
        additionalProperties: false,
      },
      async execute(input, context) {
        const { server } = input as { server?: string };
        pool.disconnect(
          context.sessionID,
          server === undefined ? undefined : vault.resolve(server).name,
        );
        return { content: JSON.stringify(pool.status(context.sessionID)) };
      },
    });
    for (const [name, description] of Object.entries(operations)) {
      const upload = name === "ssh_upload";
      const files = upload || name === "ssh_download";
      const required = files
        ? ["local", "remote"]
        : name === "ssh_exec"
          ? ["command"]
          : ["server"];
      const properties: Record<string, { type: string; minLength?: number }> =
        Object.fromEntries(
          [...new Set(["server", ...required])].map((field) => [
            field,
            { type: "string", minLength: 1 },
          ]),
        );
      if (name === "ssh_exec") properties.sudo = { type: "boolean" };
      editor.add({
        name,
        description:
          description +
          " Pass server as an ID string (e.g. '2' or '#2') or alias. Use a supplied number directly, without asking for the alias. Prefix numeric aliases with '='. Successful connection selects it for this conversation.",
        input: {
          type: "object",
          properties,
          required,
          additionalProperties: false,
        },
        async execute(input, context) {
          const args = input as {
            server?: string;
            command: string;
            local: string;
            remote: string;
            sudo?: boolean;
          };
          const sudo = name === "ssh_exec" && args.sudo === true;
          const { sessionID, agent, signal } = context;
          const active = pool.status(sessionID).active;
          const profile =
            args.server !== undefined
              ? vault.resolve(args.server)
              : active
                ? vault.get(active)
                : undefined;
          if (!profile)
            throw new Error(
              "Specify a server from ssh_list or select one with /ssh use.",
            );
          const target = profile.name;
          const local = files
            ? await localPath(ctx.location.directory, args.local, upload)
            : "";
          const action = files
            ? JSON.stringify({ local, remote: args.remote })
            : (args.command ?? "connect");
          await ctx.permission.assert({
            sessionID,
            agent,
            source: {
              type: "tool",
              messageID: context.messageID,
              id: context.id,
            },
            action: name,
            resources: [
              `#${profile.id} · ${target}: ${sudo ? "[sudo] " : ""}${action}`,
            ],
          });
          signal.throwIfAborted();
          if (vault.get(target).revision !== profile.revision)
            throw new Error("SSH profile changed. Retry.");
          const result = await pool.use(sessionID, profile, async (client) => {
            if (files) {
              await transfer(
                client,
                local,
                args.remote,
                upload,
                AbortSignal.any([signal, AbortSignal.timeout(120000)]),
              );
              return { transferred: true };
            }
            return name === "ssh_exec"
              ? execute(
                  client,
                  args.command,
                  signal,
                  sudo ? profile : undefined,
                )
              : { connected: true };
          });
          return {
            content: JSON.stringify({
              id: profile.id,
              server: target,
              ...result,
            }),
          };
        },
      });
    }
  });
  return () => pool.disconnect();
}

export default Plugin.define({
  id: "opencode-ssh-manager",
  setup: (ctx) => register(ctx),
});
