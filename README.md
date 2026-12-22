# ai-dev-kit

**The toolbox for building with AI coding agents, set up in one command.**

A solo developer using OpenCode, Claude Code or Codex ends up assembling the same pieces: memory that survives between chats, code navigation that understands symbols, task tracking, token savings. Each piece installs its own way and wires into each agent differently. `devkit` does that work, keeps your settings and project git history clean, and tells you when something is broken.

- **`devkit/`**: a small shell CLI (bash and `jq`, macOS and Linux) that installs and configures five tools (`basic-memory`, `serena`, `ctx`, `rtk`, `beads`) and installs the plugins below.
- **`plugins/`**: ready-made plugins for OpenCode (7) and Claude Code (3), English and Turkish. `devkit install plugins` sets them up.

## Quick start

```bash
# Everything, for every agent, for your user
devkit install all --opencode --claude --codex --global

# Per-project tools, and keep their files out of git
devkit install beads serena --project . --opencode

# Is it healthy?
devkit doctor
```

Add `--dry-run` to see the plan first. Your own settings are never overwritten, every changed file is backed up, and `devkit uninstall` removes only what devkit wrote.

Put it on your PATH with `ln -s "$(pwd)/devkit/devkit" ~/.local/bin/devkit`.

## Documentation

- [devkit/commands.md](devkit/commands.md): every command, flag and pack.
- [plugins/](plugins/): one README per plugin.
- [docs/devkit-plan-product.md](docs/devkit-plan-product.md): plan and decisions.
- Landing page: https://ibrahimyildiz.dev/ai-dev-kit/
