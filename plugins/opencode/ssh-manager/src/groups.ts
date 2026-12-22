import type { Plugin } from "@opencode/plugin/tui";
import { t } from "./i18n.js";
import {
  DEFAULT_GROUP,
  validateGroupName,
  type Profile,
  type Vault,
} from "./vault.ts";

type Dialog = Plugin.Context["ui"]["dialog"];

const usage = () => t("group.usage");

// Default section first, then groups in creation order.
export function groupSections(profiles: Profile[], groups: string[]) {
  return [undefined, ...groups].map((group) => ({
    title: group ?? t("group.default"),
    profiles: profiles.filter((p) => p.group === group),
  }));
}

export async function createGroup(dialog: Dialog, vault: Vault, input = "") {
  const name = (
    input || (await dialog.prompt({ title: t("group.newName") }))
  )?.trim();
  if (name === undefined) return;
  validateGroupName(name);
  vault.addGroup(name);
  return name;
}

function assign(vault: Vault, alias: string, group: string | undefined) {
  vault.assignGroup(alias, group);
  const saved = vault.get(alias);
  return `#${saved.id} · ${alias} → ${saved.group ?? t("group.default")}`;
}

export async function moveToGroup(dialog: Dialog, vault: Vault, alias: string) {
  const selection = await dialog.select({
    title: t("group.forAlias", { alias }),
    options: [
      ...vault.groups().map((g) => ({ title: g, value: `group:${g}` })),
      { title: t("group.noGroup"), value: "+default" },
      { title: t("group.newGroup"), value: "+new" },
    ],
  });
  if (!selection) return;
  if (selection === "+default") return assign(vault, alias, undefined);
  const group =
    selection === "+new"
      ? await createGroup(dialog, vault)
      : selection.slice("group:".length);
  if (group === undefined) return;
  return assign(vault, alias, group);
}

// `/ssh group add 2 Production` creates the group when it does not exist yet.
function addToGroup(dialog: Dialog, vault: Vault, target: string) {
  // Aliases may contain spaces, so an inline group needs a numeric server ID.
  const inline = target.match(/^(#?\d+)\s+(.+)$/);
  if (!inline) return moveToGroup(dialog, vault, vault.resolve(target).name);
  const [, server, group] = inline;
  const alias = vault.resolve(server).name;
  if (group.toLowerCase() === DEFAULT_GROUP)
    return assign(vault, alias, undefined);
  if (!vault.findGroup(group)) vault.addGroup(group);
  return assign(vault, alias, group);
}

async function deleteGroup(dialog: Dialog, vault: Vault, input: string) {
  const group = vault.findGroup(input);
  if (!group) throw new Error(t("group.unknown"));
  const confirmed = await dialog.confirm({
    title: t("group.deleteTitle", { group }),
    message: t("group.deleteMessage"),
  });
  if (!confirmed) return;
  vault.removeGroup(group);
  return `Group ${group} deleted`;
}

// Returns undefined for any command that is not about groups.
export function parseGroupCommand(command: string) {
  const match = command.match(/^(add\s+group|group)(?:\s+(.*))?$/);
  if (!match) return;
  const rest = match[2]?.trim() ?? "";
  if (match[1] !== "group") return { verb: "create", argument: rest };
  const [, verb = "", argument = ""] = rest.match(/^(\S*)\s*(.*)$/) ?? [];
  return { verb, argument };
}

export async function runGroupCommand(
  dialog: Dialog,
  vault: Vault,
  { verb, argument }: { verb: string; argument: string },
) {
  if (verb === "create") {
    const name = await createGroup(dialog, vault, argument);
    return name === undefined ? undefined : `Group ${name} created`;
  }
  if (!argument) throw new Error(usage());
  if (verb === "add") return addToGroup(dialog, vault, argument);
  if (verb === "remove")
    return assign(vault, vault.resolve(argument).name, undefined);
  if (verb === "delete") return deleteGroup(dialog, vault, argument);
  throw new Error(usage());
}
