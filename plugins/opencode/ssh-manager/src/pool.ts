import type { Client } from "ssh2";
import type { Profile } from "./vault.ts";
import { connect } from "./ssh.ts";

interface Connection {
  session: string;
  profile: string;
  revision: string;
  ready: Promise<Client>;
  busy: number;
  timer?: NodeJS.Timeout;
}

export class Pool {
  private connections = new Map<string, Connection>();
  private selected = new Map<string, string>();
  private idleMs: number;
  constructor(idleMs = 300000) {
    this.idleMs = idleMs;
  }

  status(session: string) {
    return {
      active: this.selected.get(session),
      connections: Array.from(this.connections.values())
        .filter((c) => c.session === session)
        .map((c) => c.profile),
    };
  }

  private drop(key: string, entry: Connection) {
    if (this.connections.get(key) !== entry) return;
    this.connections.delete(key);
    clearTimeout(entry.timer);
    void entry.ready.then(
      (client) => client.end(),
      () => undefined,
    );
  }

  disconnect(session?: string, profile?: string) {
    for (const [key, entry] of this.connections) {
      if (
        (!session || entry.session === session) &&
        (!profile || profile === entry.profile)
      )
        this.drop(key, entry);
    }
    for (const [id, name] of this.selected) {
      if ((!session || session === id) && (!profile || profile === name))
        this.selected.delete(id);
    }
  }

  async use<T>(
    session: string,
    profile: Profile,
    work: (client: Client) => Promise<T>,
  ) {
    const key = `${session}:${profile.name}`;
    let entry = this.connections.get(key);
    if (entry && entry.revision !== profile.revision) {
      this.drop(key, entry);
      entry = undefined;
    }
    if (!entry) {
      const current: Connection = {
        profile: profile.name,
        session,
        revision: profile.revision,
        busy: 0,
        ready: connect(profile),
      };
      this.connections.set(key, current);
      void current.ready.then(
        (client) => client.once("close", () => this.drop(key, current)),
        () => this.drop(key, current),
      );
      entry = current;
    }
    const current = entry;
    clearTimeout(current.timer);
    current.busy++;
    try {
      const client = await current.ready;
      if (this.connections.get(key) !== current)
        throw new Error("SSH session disconnected.");
      this.selected.set(session, profile.name);
      return await work(client);
    } finally {
      current.busy--;
      if (!current.busy && this.connections.get(key) === current)
        current.timer = setTimeout(
          () => this.drop(key, current),
          this.idleMs,
        ).unref();
    }
  }
}
