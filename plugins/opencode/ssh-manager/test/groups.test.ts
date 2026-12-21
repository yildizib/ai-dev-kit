import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Vault } from "../src/vault.ts";
import { register } from "../src/index.ts";
import {
  groupSections,
  parseGroupCommand,
  runGroupCommand,
} from "../src/groups.ts";

let root: string;
let vault: Vault;
let answers: unknown[];

const dialog = {
  prompt: async () => answers.shift(),
  select: async () => answers.shift(),
  confirm: async () => answers.shift(),
} as unknown as Parameters<typeof runGroupCommand>[0];

const run = (command: string) =>
  runGroupCommand(dialog, vault, parseGroupCommand(command)!);

function addServer(name: string) {
  vault.change(name, undefined, {
    name,
    host: "localhost",
    port: 22,
    username: "tester",
    fingerprint: "",
    auth: { type: "agent" },
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ssh-groups-"));
  let key: string | null = null;
  vault = new Vault(root, () => ({
    getPassword: () => key,
    setPassword: (value) => {
      key = value;
    },
  }));
  answers = [];
  addServer("web");
  addServer("db one");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("only group commands are parsed as group commands", () => {
  for (const command of ["add", "use group", "list", "2", "grouped"])
    expect(parseGroupCommand(command)).toBeUndefined();
  expect(parseGroupCommand("add group Prod EU")).toEqual({
    verb: "create",
    argument: "Prod EU",
  });
  expect(parseGroupCommand("group add 2")).toEqual({
    verb: "add",
    argument: "2",
  });
});

test("creates a group inline or from a prompt", async () => {
  await run("add group Prod");
  answers = ["Test"];
  await run("add group");
  expect(vault.groups()).toEqual(["Prod", "Test"]);
  await expect(run("add group prod")).rejects.toThrow("already exists");
  await expect(run("add group Default")).rejects.toThrow("reserved");
  await expect(run("add group a/b")).rejects.toThrow("SSH group");
});

test("assigns by picker, inline name or new group and returns to default", async () => {
  await run("add group Prod");
  answers = ["group:Prod"];
  expect(await run("group add 2")).toBe("#2 · db one → Prod");
  await run("group add #1 prod");
  expect(vault.get("web").group).toBe("Prod");
  answers = ["+new", "Lab"];
  await run("group add db one");
  expect(vault.get("db one").group).toBe("Lab");
  await run("group add 1 Staging");
  expect(vault.get("web").group).toBe("Staging");
  await run("group remove 1");
  await run("group add 2 default");
  expect(vault.list().map((p) => p.group)).toEqual([undefined, undefined]);
});

test("cancelling leaves the server unchanged", async () => {
  answers = [undefined];
  expect(await run("group add 1")).toBeUndefined();
  answers = ["+new", undefined];
  expect(await run("group add 1")).toBeUndefined();
  expect(vault.get("web").group).toBeUndefined();
  expect(vault.groups()).toEqual([]);
});

test("profile edits keep the group and regrouping keeps the revision", async () => {
  const before = vault.get("web");
  await run("group add 1 Prod");
  expect(vault.get("web").revision).toBe(before.revision);
  vault.change("web", before.revision, { ...before, host: "example.test" });
  expect(vault.get("web")).toMatchObject({
    host: "example.test",
    group: "Prod",
  });
});

test("deleting a group keeps its servers", async () => {
  await run("group add 1 Prod");
  answers = [false];
  await run("group delete Prod");
  expect(vault.groups()).toEqual(["Prod"]);
  answers = [true];
  await run("group delete prod");
  expect(vault.groups()).toEqual([]);
  expect(vault.list()).toHaveLength(2);
  expect(vault.get("web").group).toBeUndefined();
});

test("rejects incomplete and unknown commands", async () => {
  await expect(run("group")).rejects.toThrow("Use /ssh");
  await expect(run("group add")).rejects.toThrow("Use /ssh");
  await expect(run("group rename 1")).rejects.toThrow("Use /ssh");
  await expect(run("group add 9")).rejects.toThrow("Unknown SSH server");
  await expect(run("group delete Nope")).rejects.toThrow("Unknown group");
});

test("sections list ungrouped servers first", async () => {
  await run("group add 1 Prod");
  expect(
    groupSections(vault.list(), vault.groups()).map((s) => [
      s.title,
      s.profiles.map((p) => p.name),
    ]),
  ).toEqual([
    ["Default", ["db one"]],
    ["Prod", ["web"]],
  ]);
});

test("RPC profiles contain only JSON values with and without a group", async () => {
  let profiles!: () => Promise<object[]>;
  const stop = await register(
    {
      rpc: {
        register: async (
          _: unknown,
          handlers: { profiles: typeof profiles },
        ) => {
          profiles = handlers.profiles;
          return { events: { emit: async () => {} } };
        },
      },
      tool: { transform: async () => {} },
    } as unknown as Parameters<typeof register>[0],
    vault,
  );
  await run("group add 1 Prod");
  const [grouped, ungrouped] = await profiles();
  expect(grouped).toMatchObject({ group: "Prod" });
  expect(Object.keys(ungrouped)).not.toContain("group");
  stop();
});
