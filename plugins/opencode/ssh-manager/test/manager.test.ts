import { afterAll, beforeAll, expect, test } from "vitest";
import ssh from "ssh2";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { createCipheriv, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Vault, type Profile } from "../src/vault.ts";
import { connect, execute, installKey, probe, verifyHost } from "../src/ssh.ts";
import { prepareSudo } from "../src/sudo.ts";
import { Pool } from "../src/pool.ts";
import { register } from "../src/index.ts";
import { localPath, transfer } from "../src/transfer.ts";
import type { Plugin } from "@opencode/plugin";

const root = mkdtempSync(join(tmpdir(), "ssh-manager-"));
let key: string | null = null;
const vault = new Vault(root, () => ({
  getPassword: () => key,
  setPassword: (value) => {
    key = value;
  },
}));
const auth = { type: "password", password: "test-only-fake-secret" } as const;
let p: Profile;
let attempts = 0;
let allowedKey = "";
const sudoInput: string[] = [];
const connections = new Set<ssh.Connection>();
const server = new ssh.Server(
  { hostKeys: [ssh.utils.generateKeyPairSync("ed25519").private] },
  (client) => {
    connections.add(client);
    client.on("close", () => connections.delete(client));
    // Probes and failed host-key checks intentionally close before authentication.
    client.on("error", () => client.end());
    client.on("authentication", (request) => {
      if (request.method === "password") {
        attempts++;
        if (request.username === "tester" && request.password === auth.password)
          return request.accept();
      }
      if (
        request.method === "publickey" &&
        request.key.data.toString("base64") === allowedKey
      )
        return request.accept();
      request.reject();
    });
    client.on("ready", () =>
      client.on("session", (accept) => {
        const session = accept();
        session.on("exec", (accept, _, info) => {
          const stream = accept();
          if (info.command === "wait") return;
          if (info.command.startsWith("/usr/bin/sudo ")) {
            stream.on("data", (data: Buffer) =>
              sudoInput.push(data.toString()),
            );
            const prompt = info.command.match(/-p (\S+)/)?.[1];
            const ready = info.command.match(/ssh-ready-\w+/)?.[0];
            const finish = () => {
              if (ready) {
                stream.stderr.write(ready.slice(0, 5));
                stream.stderr.write(ready.slice(5) + "diagnostic");
              }
              stream.write("0\n");
              stream.exit(0);
              stream.end();
            };
            if (!prompt || info.command.endsWith("'cached'")) return finish();
            stream.once("data", (line: Buffer) => {
              if (info.command.endsWith("'truncated'"))
                stream.write("x".repeat(65530));
              if (info.command.endsWith("'retry'")) {
                stream.stderr.write("Sorry, try again.\n" + prompt);
                return;
              }
              stream.write(line.subarray(0, 4));
              stream.write(line.subarray(4));
              finish();
            });
            stream.stderr.write("Password: " + prompt.slice(0, 6));
            stream.stderr.write(prompt.slice(6));
            return;
          }
          if (info.command.includes("authorized_keys"))
            allowedKey = info.command.match(/ssh-ed25519 (\S+)'/)![1];
          stream.write(info.command === "large" ? "x".repeat(70000) : "out");
          stream.stderr.write("err");
          stream.exit(info.command === "fail" ? 7 : 0);
          stream.end();
        });
        session.on("sftp", (accept) => {
          const sftp = accept();
          let data = Buffer.alloc(0);
          sftp.on("OPEN", (id) => sftp.handle(id, Buffer.from("1")));
          sftp.on("WRITE", (id, _, offset, chunk) => {
            data = Buffer.concat([data.subarray(0, offset), chunk]);
            sftp.status(id, 0);
          });
          sftp.on("READ", (id, _, offset, len) => {
            const source = Buffer.from("download");
            if (offset >= source.length) sftp.status(id, 1);
            else sftp.data(id, source.subarray(offset, offset + len));
          });
          sftp.on("CLOSE", (id) => sftp.status(id, 0));
        });
      }),
    );
  },
);

beforeAll(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const target = {
    name: "demo",
    host: "127.0.0.1",
    username: "tester",
    port: (server.address() as AddressInfo).port,
  };
  vault.change(target.name, undefined, {
    ...target,
    auth,
    fingerprint: await probe(target),
  });
  p = vault.get(target.name);
});
afterAll(() => {
  for (const c of connections) c.end();
  server.close();
  rmSync(root, { recursive: true, force: true });
});

test("encrypted profiles survive edits, reject stale updates and tampering", () => {
  const path = join(root, "vault.enc");
  const raw = readFileSync(path);
  for (const field of [auth.password, p.username, p.host])
    expect(raw.includes(field)).toBe(false);
  expect(() => vault.change(p.name, undefined, p)).toThrow(/already/);
  const damaged = Buffer.from(raw);
  damaged[30] ^= 1;
  writeFileSync(path, damaged);
  try {
    expect(() => vault.list()).toThrow(/authentication/);
  } finally {
    writeFileSync(path, raw);
  }
  vault.change("other", undefined, { ...p, name: "other" });
  vault.change("other", vault.get("other").revision);
  expect(() => vault.get("other")).toThrow(/Unknown/);
});

test("aliases allow only ASCII letters, digits, spaces, hyphens and underscores up to 100 characters", () => {
  const names = new Vault(join(root, "aliases"), () => ({
    getPassword: () => key,
    setPassword: (value) => {
      key = value;
    },
  }));
  const limit = "A".repeat(100);
  for (const name of ["2", "EU West_12-a", limit]) {
    names.change(name, undefined, { ...p, name });
    expect(names.get(name).name).toBe(name);
  }
  for (const name of [
    limit + "a",
    "   ",
    "a\nb",
    "\x1b[2J",
    "a.b",
    "ş",
    "a/b",
    "+add",
    "🚀",
  ]) {
    expect(() => names.change(name, undefined, { ...p, name })).toThrow(
      /alias/,
    );
  }
  expect(names.list()).toHaveLength(3);
  expect(names.resolve("2").name).toBe("EU West_12-a");
  expect(names.resolve("=2").id).toBe(1);
});

test("legacy encrypted profiles keep IDs across edits, removals and reopening", () => {
  const dir = mkdtempSync(join(root, "legacy-"));
  const store = () => ({
    getPassword: () => key,
    setPassword: () => {
      throw new Error("Unexpected key replacement");
    },
  });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key!, "base64"), iv);
  const previous = ["old.name", "Demo Server"].map((name) => ({
    ...p,
    id: undefined,
    name,
  }));
  const payload = Buffer.concat([
    cipher.update(JSON.stringify(previous)),
    cipher.final(),
  ]);
  writeFileSync(
    join(dir, "vault.enc"),
    Buffer.concat([iv, cipher.getAuthTag(), payload]),
  );
  const legacy = new Vault(dir, store);
  const first = legacy.resolve("#1");
  expect(first.name).toBe("old.name");
  legacy.change(first.name, first.revision, { ...first, port: 2222 });
  expect(legacy.resolve("1").port).toBe(2222);
  expect(legacy.resolve("2").auth).toEqual(auth);
  legacy.change("Demo Server", legacy.resolve("2").revision);
  const reopened = new Vault(dir, store);
  reopened.change("New", undefined, { ...p, name: "New" });
  expect(reopened.resolve("3").name).toBe("New");
  expect(() => reopened.resolve("2")).toThrow(/Unknown/);
});

test("two offline profiles stay listed, and credentials are withheld until host approval", async () => {
  const count = attempts;
  const offline = new Vault(join(root, "offline"), () => ({
    getPassword: () => key,
    setPassword: (value) => {
      key = value;
    },
  }));
  for (const name of ["first", "second"]) {
    offline.change(name, undefined, { ...p, name, fingerprint: "" });
  }
  expect(offline.list().map((item) => item.name)).toEqual(["first", "second"]);
  const pending = offline.get("first");
  await expect(connect(pending)).rejects.toThrow("/ssh test 1");
  expect(await verifyHost(offline, pending, async () => false)).toBeUndefined();
  expect(offline.get("first").fingerprint).toBe("");
  const approved = await verifyHost(offline, pending, async (message) =>
    message.includes(p.fingerprint),
  );
  expect(attempts).toBe(count);
  expect(approved?.fingerprint).toBe(p.fingerprint);
  (await connect(offline.get("first"))).end();
  expect(attempts).toBe(count + 1);
  expect(offline.get("second").fingerprint).toBe("");
});

test("host key mismatch stops authentication; bad passwords never appear in errors", async () => {
  const count = attempts;
  await expect(connect({ ...p, fingerprint: "wrong" })).rejects.toThrow(
    /host key changed/,
  );
  expect(attempts).toBe(count);
  await expect(
    connect({ ...p, auth: { type: "password", password: "wrong" } }),
  ).rejects.toThrow(/^SSH connection or authentication failed\.$/);
});

test("reuses connections only inside a conversation and never retries a command", async () => {
  const pool = new Pool();
  const use = (session: string) => pool.use(session, p, async (c) => c);
  try {
    const [one, two, other] = await Promise.all([use("a"), use("a"), use("b")]);
    expect(one).toBe(two);
    expect(other).not.toBe(one);
    expect(await execute(one, "fail", AbortSignal.timeout(1000))).toMatchObject(
      { stdout: "out", stderr: "err", exitCode: 7 },
    );
    expect(
      (await execute(one, "large", AbortSignal.timeout(1000))).truncated,
    ).toBe(true);
    await expect(execute(one, "wait", AbortSignal.timeout(80))).rejects.toThrow(
      /cancelled/,
    );
    pool.disconnect("a");
    expect(pool.status("a").active).toBeUndefined();
    expect(pool.status("b").connections).toEqual(["demo"]);
  } finally {
    pool.disconnect();
  }
});

test("key replacement requires a new key-authenticated connection", async () => {
  const candidate = await installKey(p);
  expect(candidate.auth.type).toBe("key");
  expect(allowedKey.length).toBeGreaterThan(40);
});

test("sudo replies once to a split prompt, hides echoes and skips cached auth", async () => {
  const client = await connect(p);
  const run = (command: string, profile = p) =>
    execute(client, command, AbortSignal.timeout(2000), profile);
  try {
    sudoInput.length = 0;
    await expect(run("cached")).resolves.toMatchObject({
      stdout: "0\n",
      stderr: "diagnostic",
      exitCode: 0,
    });
    await run("id -u", { ...p, sudo: { type: "passwordless" } });
    expect(sudoInput).toEqual([]);
    await expect(run("id -u")).resolves.toMatchObject({
      stdout: "[redacted]\n0\n",
      stderr: "diagnostic",
      exitCode: 0,
    });
    expect(sudoInput).toEqual([auth.password + "\n"]);
    await expect(
      run("retry", { ...p, sudo: { type: "password", password: "other" } }),
    ).rejects.toThrow(/Sudo authentication failed/);
    expect(sudoInput).toEqual([auth.password + "\n", "other\n"]);
    const clipped = await run("truncated");
    expect(clipped.truncated).toBe(true);
    expect(clipped.stdout).not.toContain(auth.password.slice(0, 6));
    await expect(
      run("id -u", {
        ...p,
        auth: { type: "password", password: "first\nsecond" },
      }),
    ).rejects.toThrow(/single-line/);
  } finally {
    client.end();
  }
});

test("sudo isolates the command from authentication input and preserves shell quoting", () => {
  const command = `printf '%s' 'a "quoted" $value'; cat`;
  for (const profile of [p, { ...p, auth: { type: "agent" as const } }]) {
    const sudo = prepareSudo(command, profile);
    expect(sudo.command).not.toContain(auth.password);
    // Replace only sudo with a local stand-in; run the actual nested shells.
    const shell = sudo.command.replace(/^\/usr\/bin\/sudo .*? -- /, "");
    expect(shell).toMatch(/^\/bin\/sh /);
    // The command redirects stdin from /dev/null, so the shell may exit before the input is written;
    // on Linux that shows up as EPIPE. Only the output matters here.
    const result = spawnSync("/bin/sh", ["-c", shell], {
      input: "must not reach cat\n",
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    });
    expect(result.stdout).toBe('a "quoted" $value');
  }
});

test("transfers files via SFTP and refuses local overwrite or project escape", async () => {
  const client = await connect(p);
  const path = await localPath(root, "result", false);
  const signal = AbortSignal.timeout(3000);
  try {
    await transfer(client, path, "remote", false, signal);
    expect(readFileSync(path, "utf8")).toBe("download");
    await transfer(client, path, "remote", true, signal);
    await expect(
      transfer(client, path, "remote", false, signal),
    ).rejects.toThrow(/EEXIST/);
    await expect(localPath(root, "../escape", false)).rejects.toThrow(/inside/);
  } finally {
    client.end();
  }
});

test("sidebar receives only display fields; tools respect permission denial and target selection", async () => {
  type Tool = {
    name: string;
    execute: (input: object, ctx: object) => Promise<{ content: string }>;
  };
  const tools = new Map<string, Tool>();
  let rpc!: {
    profiles: () => Promise<unknown>;
    session: (args: object) => Promise<string>;
  };
  let allow = false;
  let permission = "";
  const cleanup = await register(
    {
      rpc: {
        register: (_: unknown, handlers: typeof rpc) => {
          rpc = handlers;
          return { events: { emit: async () => {} } };
        },
      },
      tool: {
        transform: (add: (editor: object) => void) =>
          add({ add: (tool: Tool) => tools.set(tool.name, tool) }),
      },
      permission: {
        assert: async ({ resources }: { resources: string[] }) => {
          permission = resources[0];
          if (!allow) throw new Error("denied");
        },
      },
    } as unknown as Plugin.Context,
    vault,
  );
  const call = (name: string, input: object) =>
    tools
      .get(name)!
      .execute(input, { sessionID: "s", signal: AbortSignal.timeout(2000) });
  try {
    expect(await rpc.profiles()).toEqual([
      {
        id: p.id,
        name: p.name,
        host: p.host,
        port: p.port,
        username: p.username,
        fingerprint: p.fingerprint,
        method: "password",
      },
    ]);
    expect((await call("ssh_list", {})).content).not.toContain(p.username);
    expect(JSON.parse((await call("ssh_list", {})).content).profiles).toEqual([
      { id: 1, name: "demo" },
    ]);
    await expect(
      call("ssh_exec", { server: p.name, command: "fail" }),
    ).rejects.toThrow("denied");
    await expect(
      call("ssh_exec", { server: String(p.id), command: "id -u", sudo: true }),
    ).rejects.toThrow("denied");
    expect(permission).toBe("#1 · demo: [sudo] id -u");
    allow = true;
    await expect(call("ssh_exec", { command: "fail" })).rejects.toThrow(
      /Specify/,
    );
    expect(
      JSON.parse(
        (await call("ssh_exec", { server: "1", command: "fail" })).content,
      ),
    ).toMatchObject({ id: 1, server: "demo", exitCode: 7 });
    await expect(
      call("ssh_exec", { server: "9999", command: "fail" }),
    ).rejects.toThrow(/Unknown/);
    await call("ssh_disconnect", { server: "#1" });
    expect(
      await rpc.session({ session: "s", action: "use", name: p.name }),
    ).toContain("#1 · demo");
    expect(
      JSON.parse((await call("ssh_exec", { command: "fail" })).content),
    ).toMatchObject({ server: "demo", exitCode: 7 });
    sudoInput.length = 0;
    const elevated = await call("ssh_exec", { command: "id -u", sudo: true });
    expect(sudoInput).toEqual([auth.password + "\n"]);
    expect(elevated.content).not.toContain(auth.password);
    expect(JSON.parse(elevated.content)).toMatchObject({
      exitCode: 0,
      server: "demo",
    });
    await rpc.session({ session: "", action: "invalidate", name: p.name });
    expect((await call("ssh_list", {})).content).not.toContain("active");
  } finally {
    cleanup();
  }
});
