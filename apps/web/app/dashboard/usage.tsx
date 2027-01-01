import type { LibraryItem } from "@stylenome/api-client";
import { useState, type ReactNode } from "react";
import { usageByDay, usageByTool } from "./insights";
import { plural } from "./shared";

const short = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
export const dayLabel = (day: string) => short.format(new Date(day));

export function UsageChart({
  items,
  title,
}: {
  items: LibraryItem[];
  title: ReactNode;
}) {
  return (
    <DayChart
      title={title}
      noun="call"
      days={usageByDay(items).map(({ day, calls }) => ({ day, count: calls }))}
      empty="No calls yet. They appear here when Claude Code, Cursor or another tool reads a design you shared"
    />
  );
}

/** A count per day. The list doubles as the text version of the chart. */
export function DayChart({
  days,
  noun,
  title,
  empty,
}: {
  /** UTC days, oldest first. */
  days: { day: string; count: number }[];
  noun: string;
  title: ReactNode;
  empty: string;
}) {
  const [pointed, setPointed] = useState<string>();
  const total = days.reduce((sum, { count }) => sum + count, 0);
  const most = Math.max(...days.map(({ count }) => count));
  const shown = days.find(({ day }) => day === pointed);
  return (
    <div className="usage">
      <div className="usage-heading">
        {title}
        <p>
          {shown
            ? `${dayLabel(shown.day)}: ${plural(shown.count, noun)}`
            : `${plural(total, noun)} in ${days.length} days`}
        </p>
      </div>
      <div className="usage-plot" data-empty={!total}>
        {total > 0 && <span aria-hidden>{most}</span>}
        <ol onPointerLeave={() => setPointed(undefined)}>
          {days.map(({ day, count }) => (
            <li
              key={day}
              data-pointed={day === pointed}
              onPointerEnter={() => setPointed(day)}
            >
              <i
                aria-hidden
                style={{ height: total ? `${(100 * count) / most}%` : 0 }}
              />
              <span className="sr-only">
                {dayLabel(day)}: {plural(count, noun)}
              </span>
            </li>
          ))}
        </ol>
        {!total && <p>{empty}</p>}
      </div>
      <div className="usage-axis" aria-hidden>
        <span>{dayLabel(days[0]!.day)}</span>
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
