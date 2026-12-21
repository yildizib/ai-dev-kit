import { randomBytes } from "node:crypto";
import type { Profile } from "./vault.ts";

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

export function prepareSudo(command: string, profile: Profile) {
  const credential = profile.sudo ?? profile.auth;
  if (credential.type !== "password")
    return {
      command: `/usr/bin/sudo -n -- /bin/sh -c ${quote(command)} </dev/null`,
    };

  const { password } = credential;
  if (!password || /[\0\r\n]/.test(password))
    throw new Error(
      "Sudo requires a single-line password. Use /ssh sudo to configure it.",
    );

  const nonce = randomBytes(16).toString("hex");
  const prompt = `ssh-sudo-${nonce}`;
  const ready = `ssh-ready-${nonce}`;
  // Detach stdin and stop answering prompts before running any user command.
  const script = `exec </dev/null; printf %s ${ready} >&2; exec /bin/sh -c "$1"`;
  let pending = "";
  let sent = false;
  let started = false;
  return {
    command: `/usr/bin/sudo -S -p ${prompt} -- /bin/sh -c ${quote(script)} sh ${quote(command)}`,
    handshake: {
      // Tokens can span SSH packets. Latin-1 keeps byte offsets exact.
      stderr(chunk: Buffer, send: (line: string) => void) {
        if (started) return chunk;
        const data = pending + chunk.toString("latin1");
        const start = data.indexOf(ready);
        if (start !== -1) {
          started = true;
          return chunk.subarray(start + ready.length - pending.length);
        }
        const request = data.indexOf(prompt);
        if (request !== -1) {
          if (sent || data.includes(prompt, request + prompt.length))
            throw new Error(
              "Sudo authentication failed. Check /ssh sudo settings.",
            );
          sent = true;
          send(password + "\n");
        }
        const tail =
          request === -1 ? data : data.slice(request + prompt.length);
        pending = tail.slice(1 - Math.max(prompt.length, ready.length));
      },
      get started() {
        return started;
      },
      redact(text: string, clipped: boolean) {
        if (!sent) return text;
        const safe = text.replaceAll(password, "[redacted]");
        if (!clipped) return safe;
        // The output cap may have cut an echo in the middle of the password.
        const start = safe.indexOf(password[0], safe.length - password.length);
        return start < 0 ? safe : safe.slice(0, start) + "[redacted]";
      },
    },
  };
}
