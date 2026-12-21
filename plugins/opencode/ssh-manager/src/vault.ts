import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Entry } from "@napi-rs/keyring";

export type Auth =
  | { type: "password"; password: string }
  | { type: "key"; privateKey: string; passphrase?: string }
  | { type: "agent" };

export interface Profile {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  fingerprint: string;
  auth: Auth;
  // Unset: reuse password authentication, or use non-interactive sudo for keys.
  sudo?: { type: "password"; password: string } | { type: "passwordless" };
  revision: string;
  // Unset: listed under the default section. Only assignGroup() changes it.
  group?: string;
}

interface Directory {
  nextId: number;
  groups: string[];
  profiles: Profile[];
}

export const DEFAULT_GROUP = "default";

export function validateGroupName(name: string) {
  if (!name.trim() || !/^[A-Za-z0-9 _-]{1,100}$/.test(name))
    throw new Error(
      "SSH group: use 1–100 characters (A–Z, a–z, 0–9, space, - or _).",
    );
  if (name.toLowerCase() === DEFAULT_GROUP)
    throw new Error('"default" is reserved for servers without a group.');
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function validateAlias(name: string) {
  if (!name.trim() || !/^[A-Za-z0-9 _-]{1,100}$/.test(name))
    throw new Error(
      "SSH alias: use 1–100 characters (A–Z, a–z, 0–9, space, - or _).",
    );
}

export function validateTarget(p: Pick<Profile, "host" | "port" | "username">) {
  if (
    !/^[a-zA-Z0-9_.:%-]{1,253}$/.test(p.host) ||
    !/^[^\s@\p{C}]{1,128}$/u.test(p.username)
  )
    throw new Error("Invalid SSH host or username.");
  if (!Number.isInteger(p.port) || p.port < 1 || p.port > 65535)
    throw new Error("Invalid port.");
}

function keyring() {
  return new Entry("opencode-ssh-manager", "vault-v1");
}

// Both parts run on the same workstation. Only the TUI writes the vault.
export class Vault {
  private file: string;
  private dir: string;
  private store: () => Pick<Entry, "getPassword" | "setPassword">;
  constructor(
    dir = join(homedir(), ".local", "share", "opencode-ssh-manager"),
    store: () => Pick<Entry, "getPassword" | "setPassword"> = keyring,
  ) {
    this.dir = dir;
    this.store = store;
    this.file = join(dir, "vault.enc");
  }

  private key(create: boolean) {
    try {
      const store = this.store();
      let value = store.getPassword();
      if (!value && create) {
        value = randomBytes(32).toString("base64");
        store.setPassword(value);
      }
      if (value && Buffer.from(value, "base64").length === 32)
        return Buffer.from(value, "base64");
    } catch {
      throw new Error("Cannot access the OS keyring. Unlock it and retry.");
    }
    throw new Error("Missing or invalid SSH vault key.");
  }

  private read(): Directory {
    let data: Buffer;
    try {
      data = readFileSync(this.file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT")
        return { nextId: 1, groups: [], profiles: [] };
      throw e;
    }
    const key = this.key(false);
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        data.subarray(0, 12),
      );
      decipher.setAuthTag(data.subarray(12, 28));
      const saved = JSON.parse(
        Buffer.concat([
          decipher.update(data.subarray(28)),
          decipher.final(),
        ]).toString(),
      );
      // Older vaults stored a plain array. Preserve its order until the next write.
      if (Array.isArray(saved)) {
        return {
          nextId: saved.length + 1,
          groups: [],
          profiles: saved.map((profile, index) => ({
            ...profile,
            id: index + 1,
          })),
        };
      }
      if (!Number.isSafeInteger(saved.nextId) || !Array.isArray(saved.profiles))
        throw new Error("Invalid profile directory.");
      // Vaults written before groups existed have no group list.
      return { ...saved, groups: saved.groups ?? [] };
    } catch {
      throw new Error(
        "SSH vault authentication failed. Check the file and keyring.",
      );
    }
  }

  list(): Profile[] {
    return this.read().profiles;
  }

  resolve(reference: string) {
    if (reference.startsWith("=")) return this.get(reference.slice(1));
    if (!/^#?\d+$/.test(reference)) return this.get(reference);
    const id = Number(reference.replace(/^#/, ""));
    const profile = this.list().find((p) => p.id === id);
    if (!profile) throw new Error(`Unknown SSH server #${id}. Use /ssh list.`);
    return profile;
  }

  get(name: string) {
    const profile = this.list().find((p) => p.name === name);
    if (!profile) throw new Error("Unknown server. Use /ssh list.");
    return profile;
  }

  groups(): string[] {
    return this.read().groups;
  }

  findGroup(name: string) {
    return this.groups().find((group) => sameName(group, name));
  }

  addGroup(name: string) {
    validateGroupName(name);
    this.update((directory) => {
      if (directory.groups.some((group) => sameName(group, name)))
        throw new Error("Group already exists.");
      directory.groups.push(name);
    });
  }

  // Servers in a deleted group move back to the default section.
  removeGroup(name: string) {
    this.update((directory) => {
      const group = this.requireGroup(directory, name);
      directory.groups = directory.groups.filter((g) => g !== group);
      for (const profile of directory.profiles)
        if (profile.group === group) delete profile.group;
    });
  }

  // Keeps the revision, so regrouping does not drop open connections.
  assignGroup(alias: string, name: string | undefined) {
    this.update((directory) => {
      const profile = directory.profiles.find((p) => p.name === alias);
      if (!profile) throw new Error("Unknown server. Use /ssh list.");
      if (name === undefined) delete profile.group;
      else profile.group = this.requireGroup(directory, name);
    });
  }

  private requireGroup(directory: Directory, name: string) {
    const group = directory.groups.find((g) => sameName(g, name));
    if (!group)
      throw new Error("Unknown group. Create it with /ssh add group.");
    return group;
  }

  change(
    name: string,
    previous: string | undefined,
    next?: Omit<Profile, "revision" | "id">,
  ) {
    if (next) {
      if (previous === undefined) validateAlias(name);
      validateTarget(next);
      if (name !== next.name || typeof next.fingerprint !== "string")
        throw new Error("Invalid SSH profile.");
    }
    this.update((directory) => {
      const current = directory.profiles.find((p) => p.name === name);
      if (current?.revision !== previous)
        throw new Error("Alias already exists or changed. Reopen /ssh.");
      if (next) {
        const updated = {
          ...next,
          group: current?.group,
          id: current?.id ?? directory.nextId++,
          revision: randomBytes(16).toString("hex"),
        };
        if (current)
          directory.profiles[directory.profiles.indexOf(current)] = updated;
        else directory.profiles.push(updated);
      } else {
        directory.profiles = directory.profiles.filter((p) => p.name !== name);
      }
    });
  }

  private update(mutate: (directory: Directory) => void) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = this.file + ".new";
    const fd = openSync(tmp, "wx", 0o600);
    let committed = false;
    try {
      const directory = this.read();
      mutate(directory);
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", this.key(true), iv);
      const data = Buffer.concat([
        cipher.update(JSON.stringify(directory)),
        cipher.final(),
      ]);
      writeFileSync(fd, Buffer.concat([iv, cipher.getAuthTag(), data]));
      renameSync(tmp, this.file);
      committed = true;
    } finally {
      closeSync(fd);
      if (!committed) rmSync(tmp, { force: true });
    }
  }
}
