import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryItem } from "@stylenome/api-client";
import { Link2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { CommandBlock } from "../copy-command";
import { Button } from "../ui/button";
import { callsTo, usageByTool, usageDays } from "./insights";
import { ago, mcpCommand, mcpName, plural, Stats } from "./shared";
import { ToolRanking, UsageChart } from "./usage";

const clients = {
  "Claude Code": {
    place: "Run in your project",
    text: mcpCommand,
  },
  Cursor: {
    place: "Add to .cursor/mcp.json",
    text: (name: string, url: string) =>
      JSON.stringify({ mcpServers: { [mcpName(name)]: { url } } }, null, 2),
  },
  "VS Code": {
    place: "Add to .vscode/mcp.json",
    text: (name: string, url: string) =>
      JSON.stringify(
        { servers: { [mcpName(name)]: { type: "http", url } } },
        null,
        2,
      ),
  },
  Codex: {
    place: "Add to ~/.codex/config.toml",
    text: (name: string, url: string) =>
      `[mcp_servers.${mcpName(name)}]\nurl = "${url}"`,
  },
  Other: {
    place: "Streamable HTTP address",
    text: (_name: string, url: string) => url,
  },
};
type Client = keyof typeof clients;

const tools = [
  ["get_design_overview", "Reads the rules and what else is available"],
  ["get_design_brief", "Reads the written design brief, when there is one"],
  ["get_tokens", "Gets tokens as CSS variables, Tailwind or JSON"],
  ["get_section", "Reads one part of DESIGN.md"],
  ["get_component", "Gets a component as CSS, with variants and states"],
  ["get_screenshot", "Looks at a reference screenshot"],
  ["check_css", "Finds values in its CSS that are not in the design"],
  ["search_website_text", "Searches the saved text, when it was kept"],
  ["get_motion", "Reads the rebuilt animations, when they were captured"],
  ["ask_design", "Asks your AI model about the design, when one is set up"],
  ["plan_screen", "Has your AI model plan a new screen in this design"],
] as const;

export function Agents({ items }: { items: LibraryItem[] }) {
  const cache = useQueryClient();
  const ready = items.filter((item) => item.link);
  const linked = ready.filter((item) => item.share);
  const [picked, setPicked] = useState<string>();
  const [client, setClient] = useState<Client>("Claude Code");
  const share = useMutation({
    mutationFn: (id: string) => api.shareItem(id),
    onSettled: () => cache.invalidateQueries({ queryKey: ["library"] }),
  });
  const design =
    ready.find((item) => item.id === picked) ?? linked[0] ?? ready[0];
  if (!design)
    return (
      <p className="empty">
        Scan a website first. Its design can then be read by Claude Code, Cursor
        and other coding tools
      </p>
    );
  const used = new Map(usageByTool(items));
  const calls = [...used.values()].reduce((sum, count) => sum + count, 0);
  const last = items
    .flatMap((item) => item.usage?.lastAt ?? [])
    .sort()
    .at(-1);
  const { place, text } = clients[client];
  return (
    <>
      <Stats
        label="Agent totals"
        items={[
          {
            name: "Designs linked",
            value: linked.length,
            note: `of ${ready.length}`,
          },
          { name: "Calls", value: calls, note: `in ${usageDays} days` },
          {
            name: "Tools used",
            value: tools.filter(([tool]) => used.has(tool)).length,
            note: `of ${tools.length}`,
          },
          { name: "Last call", value: last ? ago(last) : "None yet" },
        ]}
      />
      <div className="agent-connect">
        <fieldset className="panel">
          <legend>Choose a design</legend>
          <ul className="agent-designs">
            {ready.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="radio"
                    name="agent-design"
                    checked={item === design}
                    onChange={() => {
                      share.reset();
                      setPicked(item.id);
                    }}
                  />
                  <span
                    className="agent-chip"
                    aria-hidden
                    style={{
                      backgroundImage: `linear-gradient(90deg, ${
                        item.palette
                          .slice(0, 4)
                          .map((color, i, all) => {
                            const step = 100 / all.length;
                            return `${color} ${i * step}% ${(i + 1) * step}%`;
                          })
                          .join(", ") || "transparent, transparent"
                      })`,
                    }}
                  />
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {item.share
                        ? item.usage
                          ? `${plural(callsTo(item), "call")}, last ${ago(item.usage.lastAt)}`
                          : "Linked, not used yet"
                        : "Private"}
                    </small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <section className="panel" aria-labelledby="connect-title">
          <h2 id="connect-title">Connect {design.name}</h2>
          {design.share ? (
            <>
              <div className="segments" role="group" aria-label="Coding tool">
                {(Object.keys(clients) as Client[]).map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={name === client}
                    onClick={() => setClient(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <CommandBlock
                key={design.id + client}
                label={place}
                action="Copy"
                command={text(design.name, design.share.mcp)}
              />
              <p>
                Then ask it to build something in this design. Anyone with the
                address can read the design until you{" "}
                <a href={`/dashboard/${design.id}#use-title`}>
                  revoke the link
                </a>
              </p>
            </>
          ) : (
            <>
              <p>
                This design is private. A coding tool needs a share link, which
                also works for anyone you give it to. You can revoke it at any
                time
              </p>
              <Button
                size="sm"
                aria-disabled={share.isPending}
                onClick={() => {
                  if (!share.isPending) share.mutate(design.id);
                }}
              >
                <Link2 aria-hidden />
                {share.isPending ? "Creating link…" : "Create share link"}
              </Button>
              {share.error && <p role="alert">{explain(share.error)}</p>}
            </>
          )}
        </section>
      </div>
      <section className="panel agent-panel" aria-labelledby="usage-title">
        <UsageChart
          items={items}
          title={<h2 id="usage-title">Calls per day</h2>}
        />
        {used.size > 0 && <ToolRanking items={items} limit={6} />}
      </section>
      <section className="panel" aria-labelledby="tools-title">
        <h2 id="tools-title">What connected tools can do</h2>
        <dl className="tool-list">
          {tools.map(([tool, does]) => (
            <div key={tool}>
              <dt>
                <code>{tool}</code>
                {used.has(tool) && (
                  <small>{plural(used.get(tool)!, "call")}</small>
                )}
              </dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
        <p>
          Counts stay in your own Stylenome storage. They hold tool names and
          totals, never prompts, code or who called
        </p>
      </section>
    </>
  );
}
