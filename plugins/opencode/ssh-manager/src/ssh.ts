import { createHash } from "node:crypto";
import ssh, { type Client, type ClientChannel, type ConnectConfig } from "ssh2";
import type { Profile, Vault } from "./vault.ts";
import { prepareSudo } from "./sudo.ts";

type Target = Pick<Profile, "host" | "port" | "username">;
type Account = Omit<Profile, "revision">;
const fingerprint = (key: Buffer) =>
  "SHA256:" +
  createHash("sha256").update(key).digest("base64").replace(/=+$/, "");

// Reject the handshake before authentication, even for servers that allow "none".
export function probe(target: Target): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new ssh.Client();
    client.on("error", () =>
      reject(new Error("Cannot obtain the SSH host key.")),
    );
    client.once("close", () => reject(new Error("SSH handshake closed.")));
    client.connect({
      host: target.host,
      port: target.port,
      username: target.username,
      readyTimeout: 15000,
      hostVerifier(key: Buffer) {
        resolve(fingerprint(key));
        return false;
      },
    });
  });
}

export async function verifyHost(
  vault: Vault,
  profile: Profile,
  confirm: (message: string) => Promise<boolean | undefined>,
) {
  const key = await probe(profile);
  if (profile.fingerprint === key) return profile;
  const warning = profile.fingerprint
    ? `Host key changed! Previously: ${profile.fingerprint}\n`
    : "";
  if (
    !(await confirm(
      `${warning}${profile.host}:${profile.port}\n${key}\nCompare this fingerprint with a trusted source before signing in.`,
    ))
  )
    return;
  vault.change(profile.name, profile.revision, {
    ...profile,
    fingerprint: key,
  });
  return vault.get(profile.name);
}

export function connect(profile: Account): Promise<Client> {
  return new Promise((resolve, reject) => {
    if (!profile.fingerprint)
      throw new Error(
        `Host key not verified. Run /ssh test ${profile.id} first.`,
      );
    const { host, port, username, auth } = profile;
    let credentials: ConnectConfig;
    if (auth.type === "agent") {
      if (!process.env.SSH_AUTH_SOCK) throw new Error("No local SSH agent.");
      credentials = { agent: process.env.SSH_AUTH_SOCK };
    } else if (auth.type === "key") {
      credentials = {
        privateKey: auth.privateKey,
        passphrase: auth.passphrase,
      };
    } else credentials = { password: auth.password };
    const client = new ssh.Client();
    let mismatch = false;
    client.on("error", () => {
      reject(
        new Error(
          mismatch
            ? "SSH host key changed. Verify it using /ssh test."
            : "SSH connection or authentication failed.",
        ),
      );
      client.destroy();
    });
    client.once("close", () => reject(new Error("SSH connection closed.")));
    client.once("ready", () => resolve(client));
    try {
      client.connect({
        host,
        port,
        username,
        ...credentials,
        readyTimeout: 15000,
        keepaliveInterval: 20000,
        hostVerifier(key: Buffer) {
          mismatch = fingerprint(key) !== profile.fingerprint;
          return !mismatch;
        },
      });
    } catch {
      reject(new Error("Invalid SSH configuration or key."));
    }
  });
}

export function execute(
  client: Client,
  command: string,
  signal: AbortSignal,
  sudoProfile?: Profile,
) {
  return new Promise<{
    stdout: string;
    stderr: string;
    exitCode: number | null;
    signal?: string;
    truncated: boolean;
  }>((resolve, reject) => {
    signal.throwIfAborted();
    const sudo = sudoProfile && prepareSudo(command, sudoProfile);
    const handshake = sudo?.handshake;
    let channel: ClientChannel | undefined;
    let done = false;
    const end = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      client.off("close", lost);
      if (error) {
        reject(error);
        channel?.close();
      }
    };
    const stop = () => end(new Error("SSH command cancelled."));
    const lost = () =>
      end(new Error("SSH connection lost; command outcome unknown."));
    const timer = setTimeout(
      () => end(new Error("SSH command timed out.")),
      120000,
    );
    signal.addEventListener("abort", stop, { once: true });
    client.once("close", lost);
    client.exec(sudo?.command ?? command, (error, stream) => {
      if (error) return end(new Error("SSH command could not start."));
      if (done) return stream.close();
      channel = stream;
      const stdout: Buffer[] = [],
        stderr: Buffer[] = [];
      const clipped = new Set<Buffer[]>();
      let remaining = 65536;
      const collect = (chunks: Buffer[], chunk: Buffer) => {
        if (chunk.length > remaining) clipped.add(chunks);
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
        remaining -= chunk.length;
      };
      const output = (chunks: Buffer[]) => {
        const text = Buffer.concat(chunks).toString();
        return handshake ? handshake.redact(text, clipped.has(chunks)) : text;
      };
      stream.on("data", (chunk: Buffer) => collect(stdout, chunk));
      stream.stderr.on("data", (chunk: Buffer) => {
        if (done) return;
        if (!handshake) return collect(stderr, chunk);
        try {
          const data = handshake.stderr(chunk, (line) => stream.end(line));
          if (data) collect(stderr, data);
        } catch (error) {
          end(error as Error);
        }
      });
      stream.on("error", lost);
      stream.once("close", (code?: number, reason?: string) => {
        if (done) return;
        if (handshake && !handshake.started)
          return end(
            new Error(
              "Sudo did not start the command. Check sudo permissions and /ssh sudo settings.",
            ),
          );
        end();
        resolve({
          stdout: output(stdout),
          stderr: output(stderr),
          exitCode: code ?? null,
          signal: reason,
          truncated: remaining < 0,
        });
      });
    });
  });
}

export async function installKey(profile: Profile) {
  const pair = ssh.utils.generateKeyPairSync("ed25519");
  const candidate: Account = {
    ...profile,
    auth: { type: "key", privateKey: pair.private },
  };
  const client = await connect(profile);
  try {
    const pub = pair.public.split(" ").slice(0, 2).join(" ");
    if (!/^ssh-ed25519 [a-zA-Z0-9+/=]+$/.test(pub))
      throw new Error("Invalid generated public key.");
    const result = await execute(
      client,
      `umask 077 && mkdir -p "$HOME/.ssh" && printf '\\n%s\\n' '${pub}' >> "$HOME/.ssh/authorized_keys"`,
      AbortSignal.timeout(30000),
    );
    if (result.exitCode !== 0) throw new Error("Failed to append public key.");
    const verification = await connect(candidate);
    verification.end();
    return candidate;
  } finally {
    client.end();
  }
}
