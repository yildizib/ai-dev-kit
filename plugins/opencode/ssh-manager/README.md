# ssh-manager

An OpenCode plugin that saves SSH servers and lets the AI run commands and transfer files on them, without ever seeing your passwords or keys.

## What it does

- Stores server profiles (alias, host, port, user, password / private key / SSH agent) in an encrypted local vault. The encryption key lives in your OS keyring.
- Gives the AI six tools: `ssh_list`, `ssh_connect`, `ssh_exec`, `ssh_upload`, `ssh_download`, `ssh_disconnect`. Every call asks for OpenCode permission and names the server.
- Checks the host key fingerprint before the first login and blocks the connection if it changes.
- Supports server groups and `sudo` (password never reaches the model).

## Where you see it

- In the TUI with the `/ssh` command (profile menu, add, test, edit, remove, groups, sudo, key install).
- In a conversation: ask "On demo, show disk usage". Add [ssh-sidebar](../ssh-sidebar) to list your servers in the sidebar.

## Install

With devkit (planned): `devkit install ssh-manager --opencode`.

By hand, from this folder:

```bash
npm ci --ignore-scripts
```

Then add the absolute path of this folder to `plugins` in `~/.config/opencode/opencode.json`:

```json
{ "plugins": ["file:///absolute/path/to/ssh-manager"] }
```

Use `/reload` to load it. The OS keyring must be available; there is no plaintext fallback.

## Use

1. `/ssh add`: pick an alias, host, port and user. Enter passwords only in the masked dialog, never in chat. Leave blank for a key file or the SSH agent.
2. `/ssh test demo`: compare the SHA-256 fingerprint with a trusted value. Chat tools only work on verified hosts.
3. `/ssh use demo` (or `/ssh 2`): select the server for this conversation. `/ssh status` shows connections, `/ssh disconnect demo` closes one.
4. Optional: `/ssh key demo` installs a generated Ed25519 key, `/ssh sudo demo` configures sudo, `/ssh add group Production` and `/ssh group add 2 Production` organize servers.

Limits: output is capped at 64 KiB, commands time out after 120 s, idle connections close after five minutes, uploads stay inside the current project, downloads need a new local file name.

## Settings

- **Language:** English by default, Turkish included. Set `DEVKIT_LANG=tr` or `"lang": "tr"` in `~/.config/devkit/config.json`. Messages sent to the AI (tool results and errors) stay English.
- Vault file: `~/.local/share/opencode-ssh-manager/vault.enc` (AES-256-GCM). It protects data at rest, not against other processes running as your user.

## Develop

`npm run check`, `npm run format:check`, `npm test` (uses a loopback SSH server and a temporary vault, no external account).
