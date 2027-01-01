import { type KeyboardEvent, type ReactNode, useState } from "react";
import { plural } from "../dashboard/shared";
import { dayLabel } from "../dashboard/usage";
import { type Analysis, share, type State, stateNames, states } from "./stats";

type Days = Analysis["days"];
const sum = (counts: Record<State, number>) =>
  stateNames.reduce((total, name) => total + counts[name], 0);

const describe = (counts: Record<State, number>) =>
  [
    plural(sum(counts), "scan"),
    ...stateNames
      .filter((name) => name !== "completed" && counts[name])
      .map((name) => `${counts[name]} ${states[name].toLowerCase()}`),
  ].join(", ");

function Axis({ days }: { days: Days }) {
  const middle = days[Math.floor(days.length / 2)]!;
  return (
    <div className="usage-axis" aria-hidden>
      <span>{dayLabel(days[0]!.day)}</span>
      {days.length > 7 && <span>{dayLabel(middle.day)}</span>}
      <span>Today</span>
    </div>
  );
}

/** One column a day, stacked by outcome. A day opens its scans. */
export function ScanChart({ days }: { days: Days }) {
  const [pointed, setPointed] = useState<string>();
  const totals = days.map(({ counts }) => sum(counts));
  const most = Math.max(...totals);
  const shown = days.find(({ day }) => day === pointed);
  const last = days.findLast(({ counts }) => sum(counts) > 0)?.day;
  // One tab stop for the chart. Arrow keys move between its days.
  const move = (event: KeyboardEvent<HTMLOListElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    const links = [...event.currentTarget.querySelectorAll("a")];
    const at = links.indexOf(event.target as HTMLAnchorElement);
    links[at + step]?.focus();
    event.preventDefault();
  };
  return (
    <div className="usage">
      <div className="usage-heading">
        <h2>Scans</h2>
        <p>
          {shown
            ? `${dayLabel(shown.day)}: ${describe(shown.counts)}`
            : `${plural(
                totals.reduce((a, b) => a + b, 0),
                "scan",
              )} in ${days.length} days`}
        </p>
      </div>
      <div className="usage-plot" data-empty={!most}>
        {most > 0 && <span aria-hidden>{most}</span>}
        <ol onPointerLeave={() => setPointed(undefined)} onKeyDown={move}>
          {days.map(({ day, counts }, i) => {
            const text = `${dayLabel(day)}: ${describe(counts)}`;
            return (
              <li
                key={i}
                data-pointed={day === pointed}
                onPointerEnter={() => setPointed(day)}
              >
                {totals[i]! > 0 && (
                  <a
                    href={`?tab=scans&day=${day}`}
                    aria-label={text}
                    tabIndex={day === (pointed ?? last) ? 0 : -1}
                    onFocus={() => setPointed(day)}
                    onBlur={() => setPointed(undefined)}
                    style={{ height: `${(100 * totals[i]!) / most}%` }}
                  >
                    {stateNames.map(
                      (name) =>
                        counts[name] > 0 && (
                          <i
                            key={name}
                            data-state={name}
                            style={{ flex: counts[name] }}
                          />
                        ),
                    )}
                  </a>
                )}
                {!totals[i] && <span className="sr-only">{text}</span>}
              </li>
            );
          })}
        </ol>
        {!most && <p>Nobody scanned a website in this time</p>}
      </div>
      <Axis days={days} />
    </div>
  );
}

const slats = 33;

/** The outcomes as an open swatch deck, one color for each. */
export function OutcomeDeck({
  counts,
  success,
  range,
}: {
  counts: Record<State, number>;
  success: number | null;
  range: number;
}) {
  const [lifted, setLifted] = useState<State>();
  const deck = share(counts, slats);
  return (
    <div className="admin-outcomes">
      <svg
        viewBox="0 0 240 136"
        role="img"
        aria-label={
          success === null
            ? "No finished scans"
            : `${percent(success)} of finished scans gave a result`
        }
      >
        {Array.from({ length: slats }, (_, i) => (
          <g
            key={i}
            transform={`translate(120 124) rotate(${(i * 180) / (slats - 1) - 90})`}
          >
            <path
              d="M-3.1-70-5-112a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3L3.1-70a2 2 0 0 1-2 2h-2.2a2 2 0 0 1-2-2Z"
              data-state={deck[i]}
              data-lifted={!!deck[i] && deck[i] === lifted}
            />
          </g>
        ))}
        <text x="120" y="108">
          {success === null ? "–" : percent(success)}
        </text>
        <text x="120" y="128">
          gave a result
        </text>
      </svg>
      <ul onPointerLeave={() => setLifted(undefined)}>
        {stateNames.map((name) => (
          <li key={name} onPointerEnter={() => setLifted(name)}>
            <a
              href={`?tab=scans&status=${name}&days=${range}`}
              onFocus={() => setLifted(name)}
              onBlur={() => setLifted(undefined)}
            >
              <i data-state={name} />
              {states[name]}
              <span>{counts[name].toLocaleString("en")}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Below 100% until nothing failed, so a rare failure still shows. */
export const percent = (part: number) =>
  `${part < 1 ? Math.min(99, Math.round(part * 100)) : 100}%`;

/** Everyone with an account, day by day. */
export function GrowthChart({ days, joined }: { days: Days; joined: number }) {
  const [pointed, setPointed] = useState<string>();
  const most = days.at(-1)!.users;
  const shown = days.find(({ day }) => day === pointed);
  const points = days
    .map(
      ({ users }, i) => `${i + 0.5} ${most ? 100 - (92 * users) / most : 100}`,
    )
    .join("L");
  return (
    <div className="usage">
      <div className="usage-heading">
        <h2>Users</h2>
        <p>
          {shown
            ? `${dayLabel(shown.day)}: ${plural(shown.users, "user")}, ${shown.added} new`
            : `${plural(joined, "sign-up")} in ${days.length} days`}
        </p>
      </div>
      <div className="usage-plot admin-growth" data-empty={!most}>
        {most > 0 && (
          <>
            <span aria-hidden>{most.toLocaleString("en")}</span>
            <svg
              viewBox={`0 0 ${days.length} 100`}
              preserveAspectRatio="none"
              aria-hidden
            >
              <path d={`M.5 100L${points}V100Z`} />
              <path d={`M${points}`} />
            </svg>
          </>
        )}
        <ol onPointerLeave={() => setPointed(undefined)}>
          {days.map(({ day, users, added }) => (
            <li
              key={day}
              data-pointed={day === pointed}
              onPointerEnter={() => setPointed(day)}
            >
              <span className="sr-only">
                {dayLabel(day)}: {plural(users, "user")}, {added} new
              </span>
            </li>
          ))}
        </ol>
        {!most && <p>Nobody has signed up yet</p>}
      </div>
      <Axis days={days} />
    </div>
  );
}

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/** When people scan, in the time zone of whoever looks. */
export function BusyHours({ hours }: { hours: number[][] }) {
  const [pointed, setPointed] = useState<[number, number]>();
  const most = Math.max(...hours.flat());
  const day = hours.findIndex((row) => row.includes(most));
  const [d, h] = pointed ?? [day, hours[day]!.indexOf(most)];
  const text = `${weekdays[d]} ${clock(h)}, ${plural(hours[d]![h]!, "scan")}`;
  return (
    <section className="panel admin-hours">
      <div className="usage-heading">
        <h2>Busy hours</h2>
        {most > 0 && <p>{pointed ? text : `Busiest: ${text}`}</p>}
      </div>
      {most > 0 ? (
        <>
          <table onPointerLeave={() => setPointed(undefined)}>
            <caption className="sr-only">
              Scans by weekday and hour, in your time zone
            </caption>
            <thead>
              <tr>
                <td />
                {hours[0]!.map((_, hour) => (
                  <th key={hour} scope="col">
                    <span className={hour % 6 ? "sr-only" : undefined}>
                      {clock(hour)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hours.map((row, d) => (
                <tr key={d}>
                  <th scope="row">{weekdays[d]}</th>
                  {row.map((count, h) => (
                    <td
                      key={h}
                      data-level={Math.ceil((4 * count) / most)}
                      onPointerEnter={() => setPointed([d, h])}
                    >
                      <i />
                      <span className="sr-only">{count}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="admin-scale" aria-hidden>
            Fewer
            {[0, 1, 2, 3, 4].map((level) => (
              <b key={level} data-level={level}>
                <i />
              </b>
            ))}
            More, in your time zone
          </p>
        </>
      ) : (
        <p className="mt-4">Nobody scanned a website in this time</p>
      )}
    </section>
  );
}

/** Labels with a bar each. `of` is the full width, the largest by default. */
export function Ranking({
  title,
  items,
  of,
  empty,
}: {
  title: ReactNode;
  items: { key: string; label: ReactNode; count: number; note?: string }[];
  of?: number;
  empty: string;
}) {
  const full = of ?? Math.max(...items.map(({ count }) => count));
  return (
    <section className="panel">
      {title}
      {items.length > 0 ? (
        <ul className="meters">
          {items.map(({ key, label, count, note }) => (
            <li key={key}>
              <span>{label}</span>
              <span>
                {count.toLocaleString("en")}
                {note && ` ${note}`}
              </span>
              <i
                aria-hidden
                style={{ width: full ? `${(100 * count) / full}%` : 0 }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4">{empty}</p>
      )}
    </section>
  );
}
