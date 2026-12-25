import type { LibraryItem } from "@stylenome/api-client";
import { useState, type ReactNode } from "react";
import { usageByDay, usageByTool, usageDays } from "./insights";
import { plural } from "./shared";

const short = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const label = (day: string) => short.format(new Date(day));

/** Calls per day. The list doubles as the text version of the chart. */
export function UsageChart({
  items,
  title,
}: {
  items: LibraryItem[];
  title: ReactNode;
}) {
  const [pointed, setPointed] = useState<string>();
  const days = usageByDay(items);
  const total = days.reduce((sum, { calls }) => sum + calls, 0);
  const most = Math.max(...days.map(({ calls }) => calls));
  const shown = days.find(({ day }) => day === pointed);
  return (
    <div className="usage">
      <div className="usage-heading">
        {title}
        <p>
          {shown
            ? `${label(shown.day)}: ${plural(shown.calls, "call")}`
            : `${plural(total, "call")} in ${usageDays} days`}
        </p>
      </div>
      <div className="usage-plot" data-empty={!total}>
        {total > 0 && <span aria-hidden>{most}</span>}
        <ol onPointerLeave={() => setPointed(undefined)}>
          {days.map(({ day, calls }) => (
            <li
              key={day}
              data-pointed={day === pointed}
              onPointerEnter={() => setPointed(day)}
            >
              <i
                aria-hidden
                style={{ height: total ? `${(100 * calls) / most}%` : 0 }}
              />
              <span className="sr-only">
                {label(day)}: {plural(calls, "call")}
              </span>
            </li>
          ))}
        </ol>
        {!total && (
          <p>
            No calls yet. They appear here when Claude Code, Cursor or another
            tool reads a design you shared
          </p>
        )}
      </div>
      <div className="usage-axis" aria-hidden>
        <span>{label(days[0]!.day)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export function ToolRanking({
  items,
  limit,
}: {
  items: LibraryItem[];
  limit: number;
}) {
  const tools = usageByTool(items);
  if (!tools.length)
    return (
      <div className="tool-intro">
        <h3>What a tool can do</h3>
        <ul>
          <li>Read tokens as CSS, Tailwind or JSON</li>
          <li>Look up components, states and screenshots</li>
          <li>Check its own CSS against the design</li>
        </ul>
      </div>
    );
  return (
    <div>
      <h3>Most used</h3>
      <ul className="meters">
        {tools.slice(0, limit).map(([tool, calls]) => (
          <li key={tool}>
            <code>{tool}</code>
            <span>{calls.toLocaleString("en")}</span>
            <i
              aria-hidden
              style={{ width: `${(100 * calls) / tools[0]![1]}%` }}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
