# OpenCode SSH Sidebar

An optional OpenCode 2.5.1 terminal plugin. It reads display metadata from
`opencode-ssh-manager` via the OpenCode plugin RPC. It has no vault or keyring
dependency.

Enable the manager in `opencode.json` first. Run `npm ci --ignore-scripts`
in this directory. Append its absolute directory to `plugins` in the global
`~/.config/opencode/cli.json`, preserving other entries:

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": ["/absolute/path/to/opencode-ssh-sidebar"]
}
```

Open a conversation with the sidebar visible. **SSH servers** starts collapsed.
Click the heading to load or hide the list of IDs, aliases and configured IPs or
hostnames. Servers are listed under their group, with ungrouped ones under **Default**.
**Default** starts open and other groups collapsed; click a heading to toggle it. Empty groups are not shown. Click a row for the group, host, port, username, authentication method and
SHA-256 host fingerprint. Click **Refresh** to reload. Changes from the manager
also trigger a refresh while the section is open.

Use `/ssh add` to create a profile and `/ssh 2` to select server #2.
Clicking a row only opens details; it does not connect.

Checks: `npm run check`, `npm run format:check`, `npm pack --dry-run`.
