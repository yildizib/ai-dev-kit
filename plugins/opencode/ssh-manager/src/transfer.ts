import { realpath, rm, open } from "node:fs/promises";
import {
  dirname,
  basename,
  join,
  resolve,
  relative,
  isAbsolute,
  sep,
} from "node:path";
import { pipeline } from "node:stream/promises";
import type { Client, SFTPWrapper } from "ssh2";

export async function localPath(root: string, path: string, upload: boolean) {
  const base = await realpath(root);
  const full = resolve(base, path);
  const file = upload
    ? await realpath(full)
    : join(await realpath(dirname(full)), basename(full));
  const rel = relative(base, file);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel))
    throw new Error("Local file must be inside the current project.");
  return file;
}

export async function transfer(
  client: Client,
  local: string,
  remote: string,
  upload: boolean,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const sftp = await new Promise<SFTPWrapper>((resolve, reject) =>
    client.sftp((err, stream) => (err ? reject(err) : resolve(stream))),
  );
  try {
    const file = await open(local, upload ? "r" : "wx", 0o600);
    try {
      if (upload)
        await pipeline(
          file.createReadStream(),
          sftp.createWriteStream(remote, { mode: 0o600 }),
          { signal },
        );
      else
        await pipeline(
          sftp.createReadStream(remote),
          file.createWriteStream(),
          { signal },
        );
    } catch (e) {
      if (!upload) await rm(local, { force: true });
      throw e;
    } finally {
      await file.close();
    }
  } finally {
    sftp.end();
  }
}
