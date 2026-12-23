# A clean Linux box for trying devkit and running every check: bash, jq, git, curl, node/npm and uv,
# shellcheck and shfmt, OpenCode v2 and the Claude Code CLI. No Homebrew, a normal user.
# Node 24: context-mode needs 24.15 or newer (the unit tests cover the older-Node message).
FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends bash jq git curl ca-certificates perl python3 procps tmux shellcheck shfmt \
 && rm -rf /var/lib/apt/lists/*
RUN curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
RUN useradd -m dev && mkdir -p /home/dev/.npm-global && chown -R dev /home/dev
USER dev
ENV HOME=/home/dev \
    NPM_CONFIG_PREFIX=/home/dev/.npm-global \
    PATH=/home/dev/.local/bin:/home/dev/.npm-global/bin:/home/dev/.opencode/bin:/usr/local/bin:/usr/bin:/bin
# OpenCode v2 comes from the official installer (the npm "latest" tag is still v1).
RUN curl -fsSL https://opencode.ai/install | bash >/tmp/opencode-install.log 2>&1 || (cat /tmp/opencode-install.log; exit 1)
RUN npm install -g @anthropic-ai/claude-code >/dev/null 2>&1
WORKDIR /home/dev
