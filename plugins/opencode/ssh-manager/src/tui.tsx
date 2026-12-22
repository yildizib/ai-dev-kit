import { Plugin } from "@opencode/plugin/tui";
import { useKeyboard, usePaste } from "@opentui/solid";
import { createSignal } from "solid-js";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { manager } from "./rpc.ts";
import { t } from "./i18n.js";
import {
  createGroup,
  groupSections,
  moveToGroup,
  parseGroupCommand,
  runGroupCommand,
} from "./groups.ts";
import { connect, installKey, verifyHost } from "./ssh.ts";
import {
  Vault,
  validateAlias,
  validateTarget,
  type Auth,
  type Profile,
} from "./vault.ts";

type Dialog = Plugin.Context["ui"]["dialog"];

function secret(dialog: Dialog, title: string) {
  return new Promise<string | undefined>((resolve) => {
    dialog.show(
      () => {
        let value = "";
        const [mask, setMask] = createSignal("");
        const update = (text: string) => {
          value = text;
          setMask("•".repeat([...value].length));
        };
        usePaste((event) => {
          event.preventDefault();
          event.stopPropagation();
          update(value + new TextDecoder().decode(event.bytes));
        });
        useKeyboard((key) => {
          key.preventDefault();
          key.stopPropagation();
          if (key.name === "return" || key.name === "escape") {
            resolve(key.name === "return" ? value : undefined);
            value = "";
            dialog.clear();
          } else if (key.name === "backspace")
            update([...value].slice(0, -1).join(""));
          else if (key.ctrl && key.name === "u") update("");
          else if (!key.ctrl && !key.meta && !/\p{C}/u.test(key.sequence))
            update(value + key.sequence);
        });
        return (
          <box padding={1} flexDirection="column">
            <text>
              <b>{title}</b>
            </text>
            <text>{mask()}▏</text>
            <text>Enter · Confirm Esc · Cancel Ctrl+U · Clear</text>
          </box>
        );
      },
      () => resolve(undefined),
    );
  });
}

async function credentials(
  dialog: Dialog,
  old?: Auth,
): Promise<Auth | undefined> {
  const password = await secret(dialog, t("prompt.sshPassword"));
  if (password === undefined) return;
  if (password) return { type: "password", password };
  const type = await dialog.select({
    title: t("prompt.authentication"),
    options: [
      { title: t("auth.password"), value: "password" },
      { title: t("auth.key"), value: "key" },
      { title: t("auth.agent"), value: "agent" },
      ...(old ? [{ title: t("auth.keep"), value: "keep" }] : []),
    ],
  });
  if (type === "keep") return old;
  if (type === "agent") return { type };
  if (type === "password") {
    const password = await secret(dialog, t("prompt.password"));
    if (password === "") throw new Error(t("error.passwordEmpty"));
    if (password) return { type, password };
  }
  if (type === "key") {
    const path = await dialog.prompt({
      title: t("prompt.keyFile"),
      placeholder: "~/.ssh/id_ed25519",
    });
    if (!path) return;
    const privateKey = await readFile(
      path.replace(/^~\//, homedir() + "/"),
      "utf8",
    );
    const passphrase = await secret(dialog, t("prompt.passphrase"));
    if (passphrase !== undefined)
      return { type, privateKey, passphrase: passphrase || undefined };
  }
}

export async function edit(dialog: Dialog, vault: Vault, old?: Profile) {
  const name =
    old?.name ??
    (
      await dialog.prompt({
        title: t("prompt.alias"),
      })
    )?.trim();
  if (name === undefined) return;
  if (!old) validateAlias(name);
  if (!old && vault.list().some((p) => p.name === name))
    throw new Error(t("error.aliasExists"));
  const host = (
    await dialog.prompt({ title: t("prompt.host"), value: old?.host })
  )?.trim();
  if (!host) return;
  const port = await dialog.prompt({
    title: t("prompt.port"),
    value: String(old?.port ?? 22),
  });
  if (!port) return;
  const username = (
    await dialog.prompt({ title: t("prompt.username"), value: old?.username })
  )?.trim();
  if (!username) return;
  const target = { name, host, port: Number(port), username };
  validateTarget(target);
  const same = old && old.host === host && old.port === target.port;
  const previous = same && old.username === username ? old : undefined;
  const auth = await credentials(dialog, previous?.auth);
  if (!auth) return;
  const profile = {
    ...target,
    auth,
    sudo: previous?.sudo,
    fingerprint: same ? old.fingerprint : "",
  };
  vault.change(name, old?.revision, profile);
  return name;
}

async function configureSudo(dialog: Dialog, vault: Vault, profile: Profile) {
  const current = profile.sudo
    ? profile.sudo.type === "password"
      ? t("sudo.customPassword")
      : t("sudo.passwordless")
    : profile.auth.type === "password"
      ? t("sudo.sshPassword")
      : t("sudo.passwordless");
  const mode = await dialog.select({
    title: t("sudo.title", { name: profile.name, current }),
    options: [
      ...(profile.auth.type === "password"
        ? [{ title: t("sudo.useSsh"), value: "ssh" }]
        : []),
      { title: t("sudo.setPassword"), value: "password" },
      { title: t("sudo.passwordlessOnly"), value: "passwordless" },
    ],
  });
  if (!mode) return false;
  let sudo: Profile["sudo"];
  if (mode === "password") {
    const password = await secret(dialog, t("sudo.prompt"));
    if (password === undefined) return false;
    if (!password || /[\0\r\n]/.test(password))
      throw new Error(t("sudo.invalid"));
    sudo = { type: "password", password };
  } else if (mode === "passwordless") sudo = { type: "passwordless" };
  vault.change(profile.name, profile.revision, { ...profile, sudo });
  return true;
}

export async function run(ctx: Plugin.Context, vault: Vault, input = "") {
  const { dialog } = ctx.ui;
  const route = ctx.ui.router.current();
  const session = route.type === "session" ? route.sessionID : "";
  const call = async (action: string, name = "") =>
    String(await ctx.client.rpc(manager).session({ action, name, session }));
  async function verified(alias: string, recheck = false) {
    const profile = vault.get(alias);
    if (profile.fingerprint && !recheck) return profile;
    ctx.ui.toast.show({ message: t("hostKey.checking", { alias }) });
    const result = await verifyHost(vault, profile, (message) =>
      dialog.confirm({ title: t("hostKey.verify"), message }),
    );
    if (result && result.revision !== profile.revision)
      await call("invalidate", alias);
    return result;
  }
  async function regrouped(message: string | undefined) {
    if (message) await call("refresh");
    return message;
  }
  const command = input.trim();
  const groupCommand = parseGroupCommand(command);
  if (groupCommand)
    return regrouped(await runGroupCommand(dialog, vault, groupCommand));
  let action = command.split(/\s/, 1)[0];
  let name = command.slice(action.length).trimStart();
  if (/^#?\d+$/.test(command)) {
    action = "use";
    name = command;
  }
  if (name && !["add", "list", "status"].includes(action))
    name = vault.resolve(name).name;
  if (!action || action === "list") {
    const profiles = vault.list();
    const groups = vault.groups();
    const selection = await dialog.select({
      title: t("menu.title"),
      options: [
        ...groupSections(profiles, groups).flatMap((section) =>
          section.profiles.map((p) => ({
            title: `#${p.id} · ${p.name}`,
            value: `profile:${p.name}`,
            description: `${p.username}@${p.host}:${p.port}`,
            footer: p.fingerprint
              ? p.auth.type
              : t("menu.unverified", { method: p.auth.type }),
            category: groups.length ? section.title : undefined,
          })),
        ),
        { title: t("menu.addServer"), value: "+add" },
        { title: t("menu.addGroup"), value: "+group" },
        { title: t("menu.status"), value: "+status" },
        { title: t("menu.disconnectAll"), value: "+disconnect" },
      ],
    });
    if (!selection) return;
    if (selection === "+group") {
      const created = await createGroup(dialog, vault);
      return regrouped(created && t("group.created", { name: created }));
    }
    if (selection.startsWith("+")) {
      action = selection.slice(1);
      name = "";
    } else {
      name = selection.slice("profile:".length);
      const option = await dialog.select({
        title: `#${vault.get(name).id} · ${name}`,
        options: [
          "use",
          "test",
          "edit",
          "group",
          "sudo",
          "key",
          "disconnect",
          "remove",
        ].map((value) => ({ title: value, value })),
      });
      if (!option) return;
      if (option === "group")
        return regrouped(await moveToGroup(dialog, vault, name));
      action = option;
    }
  }
  if (["use", "status", "disconnect"].includes(action)) {
    if (!session) throw new Error(t("error.noSession"));
    if (action === "use" && !name) throw new Error(t("error.useUsage"));
    if (action === "use" && !(await verified(name))) return;
    return call(action, name);
  }
  if (action === "add" || action === "edit") {
    const changed = await edit(
      dialog,
      vault,
      action === "edit" ? vault.get(name) : undefined,
    );
    if (!changed) return t("profile.cancelled");
    name = changed;
    const id = vault.get(name).id;
    await call("invalidate", name);
    if (
      !(await dialog.confirm({
        title: t("profile.saved", { id, name }),
        message: t("profile.testQuestion", { id }),
        label: { confirm: t("profile.testNow"), cancel: t("profile.later") },
      }))
    )
      return t("profile.saved", { id, name });
    action = "test";
  }
  if (action === "test") {
    const profile = await verified(name, true);
    if (!profile) return t("profile.testCancelled");
    (await connect(profile)).end();
    return t("profile.connected", { id: profile.id, name });
  } else {
    const profile = action === "key" ? await verified(name) : vault.get(name);
    if (!profile) return;
    if (action === "sudo") {
      if (!(await configureSudo(dialog, vault, profile)))
        return t("action.cancelled");
    } else if (action === "remove") {
      if (
        !(await dialog.confirm({
          title: t("delete.title", { id: profile.id, name }),
          message: t("delete.message"),
        }))
      )
        return;
      vault.change(name, profile.revision);
    } else if (action === "key") {
      if (
        !(await dialog.confirm({
          title: t("install.title", { name }),
          message: t("install.message"),
        }))
      )
        return;
      vault.change(name, profile.revision, await installKey(profile));
    } else throw new Error(t("error.useSsh"));
  }
  await call("invalidate", name);
  return t("action.complete", { name, action });
}

export default Plugin.define({
  id: "opencode-ssh-manager",
  setup(ctx) {
    const vault = new Vault();
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "ssh.manager",
          title: t("command.title"),
          palette: true,
          slash: { name: "ssh", arguments: true },
          async run(input) {
            try {
              const message = await run(ctx, vault, input);
              if (message) ctx.ui.toast.show({ message, variant: "success" });
            } catch (e) {
              await ctx.ui.dialog.alert({
                title: t("menu.title"),
                message: e instanceof Error ? e.message : t("error.failed"),
              });
            }
          },
        },
      ],
    }));
  },
});
