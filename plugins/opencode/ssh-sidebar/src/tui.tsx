import { Plugin } from "@opencode/plugin/tui";
import { Rpc } from "@opencode/plugin/rpc";
import { createSignal, For, onCleanup, Show } from "solid-js";

// Only consume the public, read-only part of the manager's RPC contract.
const directory = Rpc.define({
  id: "opencode-ssh-manager",
  methods: {
    profiles: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "array", items: { type: "object" } },
    },
  },
  events: {
    changed: {
      schema: { type: "object", properties: {}, additionalProperties: false },
    },
  },
});

interface Server {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  method: string;
  fingerprint: string;
  group?: string;
}

// Ungrouped servers first, then groups in the order of their oldest server.
function sections(servers: Server[]) {
  const groups = [...new Set(servers.flatMap((s) => s.group ?? []))];
  return [undefined, ...groups]
    .map((group) => ({
      // Headings stay hidden until at least one server has a group.
      title: groups.length ? (group ?? "Default") : "",
      servers: servers.filter((s) => s.group === group),
    }))
    .filter((section) => section.servers.length);
}

function SshSection(props: { ctx: Plugin.Context }) {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <box flexDirection="column" marginTop={1}>
      <text onMouseDown={() => setExpanded((open) => !open)}>
        <b>{expanded() ? "▾" : "▸"} SSH servers</b>
      </text>
      <Show when={expanded()}>
        <Servers ctx={props.ctx} />
      </Show>
    </box>
  );
}

function Servers(props: { ctx: Plugin.Context }) {
  const [items, setItems] = createSignal<Server[]>([]);
  const [status, setStatus] = createSignal("Loading…");
  const [openGroups, setOpenGroups] = createSignal(new Set(["Default"]));
  // Without groups there is no heading to toggle, so the list is always shown.
  const isOpen = (title: string) => !title || openGroups().has(title);
  function toggle(title: string) {
    setOpenGroups((open) => {
      const next = new Set(open);
      if (!next.delete(title)) next.add(title);
      return next;
    });
  }
  let request = 0;
  async function refresh() {
    const current = ++request;
    try {
      const servers = (await props.ctx.client
        .rpc(directory)
        .profiles({})) as Server[];
      if (current !== request) return;
      setItems(servers);
      setStatus(servers.length ? "" : "Add a server with /ssh add");
    } catch {
      if (current !== request) return;
      setItems([]);
      setStatus("Manager unavailable · Retry ↻");
    }
  }
  // A local reload is too fast to notice, so a click also confirms it.
  async function refreshOnClick() {
    setStatus("Refreshing…");
    await refresh();
    if (!status())
      props.ctx.ui.toast.show({
        message: `SSH list refreshed · ${items().length} servers`,
        variant: "success",
      });
  }
  onCleanup(
    props.ctx.client.rpc(directory).events.on("changed", () => void refresh()),
  );
  void refresh();
  function details(p: Server) {
    void props.ctx.ui.dialog.alert({
      title: `SSH #${p.id} · ${p.name}`,
      message: `Host: ${p.host}\nPort: ${p.port}\nUsername: ${p.username}\nAuthentication: ${p.method}\nGroup: ${p.group ?? "Default"}\nHost key: ${p.fingerprint || "Not verified"}\n\nSelect with /ssh ${p.id}`,
    });
  }
  return (
    <box flexDirection="column">
      <text
        fg={props.ctx.theme.text.muted}
        onMouseDown={() => void refreshOnClick()}
      >
        {status() || `${items().length} · Refresh ↻`}
      </text>
      <For each={sections(items())}>
        {(section) => (
          <box flexDirection="column" marginTop={section.title ? 1 : 0}>
            <Show when={section.title}>
              <text onMouseDown={() => toggle(section.title)}>
                <b>
                  {isOpen(section.title) ? "▾" : "▸"} {section.title}
                </b>
              </text>
              <text fg={props.ctx.theme.text.muted}>
                {"─".repeat(Math.max(section.title.length + 2, 9))}
              </text>
            </Show>
            <For each={isOpen(section.title) ? section.servers : []}>
              {(server) => (
                <box flexDirection="column">
                  <text onMouseDown={() => details(server)}>
                    <b>
                      #{server.id} · {server.name}
                    </b>
                  </text>
                  <text
                    fg={props.ctx.theme.text.muted}
                    onMouseDown={() => details(server)}
                  >
                    {server.host}
                  </text>
                </box>
              )}
            </For>
          </box>
        )}
      </For>
    </box>
  );
}

export default Plugin.define({
  id: "opencode-ssh-sidebar",
  setup(ctx) {
    return ctx.ui.slot({
      append: "sidebar.content",
      render: () => <SshSection ctx={ctx} />,
    });
  },
});
