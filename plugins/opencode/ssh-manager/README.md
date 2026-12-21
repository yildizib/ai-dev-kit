# OpenCode SSH Manager

An OpenCode 2.5.1 server + terminal plugin. The TUI manages saved profiles. The
server connects by alias and exposes SSH tools to conversations. Use a local
OpenCode service running as the same OS user as the terminal.

## Local installation

Run `npm ci --ignore-scripts` in this directory. Append the absolute plugin
directory to `plugins` in `~/.config/opencode/opencode.json` (or `.jsonc`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-ssh-manager"]
}
```

Use `/reload` to force a reload. The separate `opencode-ssh-sidebar` TUI plugin
is optional. No MCP server is required.

## Workflow

New aliases accept 1–100 characters: ASCII letters, digits, spaces, hyphens
and underscores. Use the full alias without quotes: `/ssh use Production EU-1`.
Each server also has a permanent number, shown in `/ssh list` and the sidebar.
`/ssh 2`, `/ssh use 2` and `/ssh use #2` select server 2. All commands that
take a server accept IDs. To reference the literal numeric alias `2`, use `=2`.
Removed IDs are never reused. Existing profiles receive IDs in saved order.

1. Run `/ssh add`. Choose an alias, host, port and user. Enter a password
   only in the masked dialog, never in a chat or slash command. Leave it
   blank for private key or SSH agent (`SSH_AUTH_SOCK`) options.
   Profiles are saved locally before the optional connection test. Choose
   **Test now**, `/ssh test demo` or `/ssh use demo` to verify the SHA-256
   fingerprint against a trusted value before the first login. A failed test
   does not remove the saved profile. Chat tools require a verified host.
2. Open `/ssh` or `/ssh list` for the profile menu. Use `/ssh test demo`,
   `/ssh edit demo` or `/ssh remove demo` to manage the local entry.
3. Inside a conversation, run `/ssh use demo` or ask “On demo, show disk
   usage”. `/ssh status` shows this conversation's selection and connections.
   `/ssh disconnect demo` disconnects one server; omit the alias for all.
4. For a POSIX server, `/ssh key demo` appends a generated Ed25519 public key
   to `~/.ssh/authorized_keys`, checks a new login and replaces the stored login
   with the private key. If verification or saving fails, check the remote file:
   the public key may already be present. Deleting a profile discards its local
    key and does not revoke remote access.

## Groups

Servers without a group are listed under **Default**. Group headings appear once
at least one group exists.

- `/ssh add group [name]` creates a group.
- `/ssh group add 2` asks which group server #2 belongs to.
  `/ssh group add 2 Production` assigns it directly and creates the group if
  needed. The inline name requires a numeric server ID.
- `/ssh group remove 2` moves the server back to Default.
- `/ssh group delete Production` deletes the group; its servers are kept.

Group names follow the alias character rules, are case-insensitive, and cannot
be `default`. Regrouping does not disconnect open sessions.

## Sudo

For example, ask “On #2, run `id -u` with sudo.” The `ssh_exec` input is
`{"server":"#2","command":"id -u","sudo":true}`. Omit the `sudo` prefix in
the command. The whole shell command runs elevated and its permission
resource is marked `[sudo]`. Ordinary commands never trigger password entry.

- Password profiles reuse the encrypted SSH password automatically. Key and
  agent profiles default to passwordless sudo; key passphrases are never used.
- To override this, use `/ssh sudo 2` or **sudo** in the profile menu. Select
  the SSH password, a separate password saved in the encrypted vault, or
  passwordless only (`sudo -n`). After `/ssh key`, configure a separate sudo
  password if the server requires one.
- On a verified host, the manager sends one password over SSH stdin only if
  its own `sudo -S` prompt appears. A cached authorization needs no password.
  The command receives `/dev/null` as stdin. The remote host must support
  `/usr/bin/sudo` and permit `/bin/sh -c` without a terminal. Interactive MFA
  and policies requiring a TTY are unsupported.

## Behavior and limits

- `ssh_list`, `ssh_connect`, `ssh_exec`, `ssh_upload`, `ssh_download` and
  `ssh_disconnect` are registered with OpenCode. Remote operations use the
  corresponding permission action and include the alias in the resource.
  A successful connection selects the alias for subsequent calls in that
  session. Idle connections expire after five minutes. A later call reconnects;
  interrupted commands are never replayed.
- Each command runs in a fresh noninteractive shell. Use `cd /path && command`
  when required. Command output is capped at 64 KiB and goes to the model.
  Cancelling or timing out after 120 seconds closes the channel; a remote
  process may continue. SFTP uses project-local paths. Uploads can overwrite
  remote files; downloads require a new local filename.
- `~/.local/share/opencode-ssh-manager/vault.enc` holds AES-256-GCM encrypted
  profiles including imported private key contents. The encryption key lives
  in the OS keyring under `opencode-ssh-manager` / `vault-v1`. Both are needed
  for recovery. The keyring must be available; there is no plaintext fallback.
  This protects data at rest, not against other processes running as your user.
- The sidebar RPC returns alias, configured host, port, username, authentication
  method and fingerprint only. Anyone with access to the OpenCode service can
  potentially read this metadata. A saved name is not a password.

Run `npm run check`, `npm run format:check`, `npm test` and `npm pack --dry-run`.
The test suite uses a loopback SSH server, temporary vault and in-memory key
store; it requires no external account.
