import { Plugin } from "@opencode/plugin/tui";
import { useKeyboard, usePaste } from "@opentui/solid";
import { createSignal } from "solid-js";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { manager } from "./rpc.ts";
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
  const password = await secret(
    dialog,
    "SSH password (leave blank for key, agent or other options)",
  );
  if (password === undefined) return;
  if (password) return { type: "password", password };
  const type = await dialog.select({
    title: "Authentication",
    options: [
      { title: "Enter password", value: "password" },
      { title: "Private key file", value: "key" },
      { title: "SSH agent", value: "agent" },
      ...(old ? [{ title: "Keep current credentials", value: "keep" }] : []),
    ],
  });
  if (type === "keep") return old;
  if (type === "agent") return { type };
  if (type === "password") {
    const password = await secret(dialog, "SSH password");
    if (password === "")
      throw new Error("Password is empty. Profile not saved.");
    if (password) return { type, password };
  }
  if (type === "key") {
    const path = await dialog.prompt({
      title: "Local private key file",
      placeholder: "~/.ssh/id_ed25519",
    });
    if (!path) return;
    const privateKey = await readFile(
      path.replace(/^~\//, homedir() + "/"),
      "utf8",
    );
    const passphrase = await secret(dialog, "Passphrase (Enter if none)");
    if (passphrase !== undefined)
      return { type, privateKey, passphrase: passphrase || undefined };
  }
}

export async function edit(dialog: Dialog, vault: Vault, old?: Profile) {
  const name =
    old?.name ??
    (
      await dialog.prompt({
        title: "SSH alias (1–100: A–Z, a–z, 0–9, space, - or _)",
      })
    )?.trim();
  if (name === undefined) return;
  if (!old) validateAlias(name);
  if (!old && vault.list().some((p) => p.name === name))
    throw new Error("Alias already exists.");
  const host = (
    await dialog.prompt({ title: "Host or IP", value: old?.host })
  )?.trim();
  if (!host) return;
  const port = await dialog.prompt({
    title: "Port",
    value: String(old?.port ?? 22),
  });
  if (!port) return;
  const username = (
    await dialog.prompt({ title: "Username", value: old?.username })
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
      ? "custom password"
      : "passwordless"
    : profile.auth.type === "password"
      ? "SSH password"
      : "passwordless";
  const mode = await dialog.select({
    title: `Sudo · ${profile.name} (currently ${current})`,
    options: [
      ...(profile.auth.type === "password"
        ? [{ title: "Use SSH password", value: "ssh" }]
        : []),
      { title: "Set separate sudo password", value: "password" },
      { title: "Passwordless only", value: "passwordless" },
    ],
  });
  if (!mode) return false;
  let sudo: Profile["sudo"];
  if (mode === "password") {
    const password = await secret(dialog, "Sudo password");
    if (password === undefined) return false;
    if (!password || /[\0\r\n]/.test(password))
      throw new Error("Enter a non-empty, single-line sudo password.");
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
    ctx.ui.toast.show({ message: `Checking host key for ${alias}…` });
    const result = await verifyHost(vault, profile, (message) =>
      dialog.confirm({ title: "Verify SSH host key", message }),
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
      title: "SSH Manager",
      options: [
        ...groupSections(profiles, groups).flatMap((section) =>
          section.profiles.map((p) => ({
            title: `#${p.id} · ${p.name}`,
            value: `profile:${p.name}`,
            description: `${p.username}@${p.host}:${p.port}`,
            footer: p.fingerprint ? p.auth.type : `${p.auth.type} · unverified`,
            category: groups.length ? section.title : undefined,
          })),
        ),
        { title: "+ Add server", value: "+add" },
        { title: "+ Add group", value: "+group" },
        { title: "Session status", value: "+status" },
        { title: "Disconnect all", value: "+disconnect" },
      ],
    });
    if (!selection) return;
    if (selection === "+group") {
      const created = await createGroup(dialog, vault);
      return regrouped(created && `Group ${created} created`);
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
    if (!session) throw new Error("Open a conversation first.");
    if (action === "use" && !name)
      throw new Error("Use /ssh use <number or alias>.");
    if (action === "use" && !(await verified(name))) return;
    return call(action, name);
  }
  if (action === "add" || action === "edit") {
    const changed = await edit(
      dialog,
      vault,
      action === "edit" ? vault.get(name) : undefined,
    );
    if (!changed) return "Cancelled. Profile not saved.";
    name = changed;
    const id = vault.get(name).id;
    await call("invalidate", name);
    if (
      !(await dialog.confirm({
        title: `#${id} · ${name} saved`,
        message: `Saved locally. Test the SSH connection now? You can also run /ssh test ${id} later.`,
        label: { confirm: "Test now", cancel: "Later" },
      }))
    )
      return `#${id} · ${name} saved`;
    action = "test";
  }
  if (action === "test") {
    const profile = await verified(name, true);
    if (!profile) return "Profile saved. Connection test cancelled.";
    (await connect(profile)).end();
    return `Connected to #${profile.id} · ${name}`;
  } else {
    const profile = action === "key" ? await verified(name) : vault.get(name);
    if (!profile) return;
    if (action === "sudo") {
      if (!(await configureSudo(dialog, vault, profile))) return "Cancelled.";
    } else if (action === "remove") {
      if (
        !(await dialog.confirm({
          title: `Delete #${profile.id} · ${name}?`,
          message:
            "Remove the local profile and its credentials. Remote authorized keys are not removed.",
        }))
      )
        return;
      vault.change(name, profile.revision);
    } else if (action === "key") {
      if (
        !(await dialog.confirm({
          title: `Install Ed25519 key on ${name}?`,
          message:
            "Append a public key to authorized_keys. After a successful new login, replace this profile's credentials with the generated private key.",
        }))
      )
        return;
      vault.change(name, profile.revision, await installKey(profile));
    } else throw new Error("Use /ssh to choose an action.");
  }
  await call("invalidate", name);
  return `${name}: ${action} complete`;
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
          title: "Manage SSH connections",
          palette: true,
          slash: { name: "ssh", arguments: true },
          async run(input) {
            try {
              const message = await run(ctx, vault, input);
              if (message) ctx.ui.toast.show({ message, variant: "success" });
            } catch (e) {
              await ctx.ui.dialog.alert({
                title: "SSH Manager",
                message:
                  e instanceof Error ? e.message : "SSH operation failed.",
              });
            }
          },
        },
      ],
    }));
  },
});
