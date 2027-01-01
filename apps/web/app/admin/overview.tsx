import type { AdminPanel } from "@stylenome/api-client";
import { useMemo, useState } from "react";
import { plural, Stats } from "../dashboard/shared";
import { DayChart } from "../dashboard/usage";
import {
  BusyHours,
  GrowthChart,
  OutcomeDeck,
  percent,
  Ranking,
  ScanChart,
} from "./charts";
import { analyze, type Range, ranges } from "./stats";

const gigabytes = (bytes: number) =>
  `${(bytes / 1024 ** 3).toLocaleString("en", { maximumFractionDigits: 1 })} GB`;
const span = (seconds: number) =>
  seconds >= 86_400
    ? plural(Math.floor(seconds / 86_400), "day")
    : seconds >= 3600
      ? plural(Math.floor(seconds / 3600), "hour")
      : seconds < 60
        ? "less than a minute"
        : plural(Math.floor(seconds / 60), "minute");
const signed = new Intl.NumberFormat("en", { signDisplay: "exceptZero" });
const top = 6;

export function Overview({ panel }: { panel: AdminPanel }) {
  const [range, setRange] = useState<Range>(
    () =>
      ranges.find(
        (days) =>
          String(days) === new URLSearchParams(location.search).get("days"),
      ) ?? 30,
  );
  const data = useMemo(() => analyze(panel, range), [panel, range]);
  const { users, totals, limits, server } = panel;
  const { before, success } = data;
  const emails = new Map(users.map(({ id, email }) => [id, email]));
  const active = totals.running + totals.queued;
  const used = server.disk.total - server.disk.free;
  const warnings = limits
    ? [
        server.disk.free < limits.minFreeBytes &&
          `New scans need at least ${gigabytes(limits.minFreeBytes)} of free disk space.`,
        active >= limits.scansInLine && "The scan queue is full.",
        users.length >= limits.accounts &&
          "The account limit has been reached.",
        totals.designs >= limits.designs &&
          "The design limit has been reached.",
      ].filter((warning) => warning !== false)
    : [];
  const versus = (now: number, then: number) => ({
    note: `${now === then ? "same as" : signed.format(now - then) + " vs"} previous ${range} days`,
  });
  const points = (rate: number | null) => Math.round((rate ?? 0) * 100);
  const calls = data.calls.reduce((sum, { count }) => sum + count, 0);
  const capacity = [
    ...(limits
      ? [
          { name: "Accounts", used: users.length, total: limits.accounts },
          { name: "Designs", used: totals.designs, total: limits.designs },
          { name: "Scan queue", used: active, total: limits.scansInLine },
        ].map((item) => ({
          ...item,
          text: `${item.used.toLocaleString("en")} of ${item.total.toLocaleString("en")}`,
        }))
      : []),
    {
      name: "Disk",
      used,
      total: server.disk.total,
      text: `${gigabytes(server.disk.free)} free of ${gigabytes(server.disk.total)}`,
    },
    {
      name: "Memory",
      used: server.memory.total - server.memory.free,
      total: server.memory.total,
      text: `${gigabytes(server.memory.free)} free of ${gigabytes(server.memory.total)}`,
    },
  ];
  return (
    <div className="admin-overview">
      {warnings.length > 0 && (
        <ul className="admin-warnings" role="alert">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      <div className="admin-range">
        <fieldset className="admin-filters">
          <legend className="sr-only">Time shown</legend>
          {ranges.map((days) => (
            <label key={days}>
              <input
                type="radio"
                name="range"
                checked={days === range}
                onChange={() => {
                  setRange(days);
                  // So that Back from a list returns to the same charts.
                  history.replaceState(null, "", `?days=${days}`);
                }}
              />
              {days} days
            </label>
          ))}
        </fieldset>
        <p className="admin-note">
          Each design counts once, by its latest scan
        </p>
      </div>
      <Stats
        label="Totals"
        items={[
          {
            name: "Scans",
            value: data.scans.length,
            ...versus(data.scans.length, before.scans),
          },
          {
            name: "Gave a result",
            value: success === null ? "–" : percent(success),
            ...(success !== null &&
              before.success !== null && {
                note: `${signed.format(points(success) - points(before.success))} points vs previous ${range} days`,
              }),
          },
          {
            name: "People scanning",
            value: data.people,
            ...versus(data.people, before.people),
          },
          {
            name: "New users",
            value: data.joined,
            ...versus(data.joined, before.joined),
          },
          {
            name: "Scans running",
            value: totals.running,
            note: `${totals.queued} waiting now`,
          },
        ]}
      />
      <section className="panel admin-scans">
        <ScanChart days={data.days} />
        <OutcomeDeck counts={data.counts} success={success} range={range} />
      </section>
      <section className="panel admin-wide">
        <GrowthChart days={data.days} joined={data.joined} />
      </section>
      <Ranking
        title={
          <div className="usage-heading">
            <h2>From sign-up to use</h2>
            <p>All time</p>
          </div>
        }
        of={users.length}
        items={data.journey.map(({ step, count }) => ({
          key: step,
          label: step,
          count,
          ...(users.length > 0 && {
            note: `(${percent(count / users.length)})`,
          }),
        }))}
        empty=""
      />
      <BusyHours hours={data.hours} />
      <Ranking
        title={<h2>Common problems</h2>}
        items={data.problems.slice(0, top).map(([text, count]) => ({
          key: text,
          label: (
            <a href={`?tab=scans&days=${range}&q=${encodeURIComponent(text)}`}>
              {text}
            </a>
          ),
          count,
        }))}
        empty="No scan had a problem in this time"
      />
      <div className="admin-pair">
        <Ranking
          title={<h2>Most scanned websites</h2>}
          items={data.sites.slice(0, top).map(([site, count]) => ({
            key: site,
            label: (
              <a
                href={`?tab=scans&days=${range}&q=${encodeURIComponent(site)}`}
              >
                {site}
              </a>
            ),
            count,
          }))}
          empty="Nobody scanned a website in this time"
        />
        <Ranking
          title={<h2>Most active users</h2>}
          items={data.active.slice(0, top).map(([id, count]) => ({
            key: id,
            label: emails.has(id) ? (
              <a href={`?tab=users&user=${encodeURIComponent(id)}`}>
                {emails.get(id)}
              </a>
            ) : (
              "Unknown account"
            ),
            count,
          }))}
          empty="Nobody scanned a website in this time"
        />
      </div>
      <section className="panel admin-wide">
        <DayChart
          title={<h2>Coding tools</h2>}
          noun="call"
          days={data.calls}
          empty="No coding tool read a shared design in this time"
        />
      </section>
      <Ranking
        title={
          <div className="usage-heading">
            <h2>Most used tools</h2>
            {calls > 0 && <p>{plural(data.tools.length, "tool")}</p>}
          </div>
        }
        items={data.tools.slice(0, top).map(([tool, count]) => ({
          key: tool,
          label: <code>{tool}</code>,
          count,
        }))}
        empty="They appear here once someone connects a design to Claude Code, Cursor or another tool"
      />
      <section className="panel admin-server">
        <div className="usage-heading">
          <h2>Capacity</h2>
          <p>
            Version {server.version}, running for {span(server.uptime)}
          </p>
        </div>
        <ul className="meters">
          {capacity.map(({ name, used, total, text }) => (
            <li key={name}>
              <span>{name}</span>
              <span>{text}</span>
              {total > 0 && (
                <meter
                  aria-label={`${name} used`}
                  value={used}
                  max={total}
                  high={total * 0.9}
                  optimum={0}
                />
              )}
            </li>
          ))}
        </ul>
        {limits && (
          <p>
            Each account can keep {plural(limits.designsEach, "design")}. The
            queue includes the scans that run.
          </p>
        )}
      </section>
    </div>
  );
}
