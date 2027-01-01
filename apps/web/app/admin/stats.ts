import type { AdminPanel, AdminScan } from "@stylenome/api-client";

/** What a scan came to. The order is the one charts stack and list them in. */
export const states = {
  completed: "Completed",
  warning: "With warnings",
  failed: "Failed",
  scanning: "Running",
  queued: "Waiting",
};
export type State = keyof typeof states;
export const stateNames = Object.keys(states) as State[];

export const stateOf = ({ status, failure }: AdminScan): State =>
  status === "completed" && failure ? "warning" : status;

export const ranges = [7, 30, 90] as const;
export type Range = (typeof ranges)[number];

// Swedish dates are written like ISO ones, here in the reader's time zone.
const local = new Intl.DateTimeFormat("sv");
export const dayOf = (at: string | Date) => local.format(new Date(at));

/** The reader's last days, oldest first. Ends `back` days before today. */
export function lastDays(length: number, back = 0, now = new Date()) {
  return Array.from({ length }, (_, i) =>
    dayOf(
      new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - back - (length - 1 - i),
      ),
    ),
  );
}

function rank<T>(items: T[], keyOf: (item: T) => string | null) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = keyOf(item);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function countStates(scans: AdminScan[]) {
  const counts = {
    completed: 0,
    warning: 0,
    failed: 0,
    scanning: 0,
    queued: 0,
  };
  for (const scan of scans) counts[stateOf(scan)]++;
  return counts;
}

/** The share of finished scans with a usable result. Null without any. */
export function successRate(scans: AdminScan[]) {
  const { completed, warning, failed } = countStates(scans);
  const finished = completed + warning + failed;
  return finished ? (completed + warning) / finished : null;
}

/** Splits `slots` by count. Whatever happened at all gets at least one. */
export function share(counts: Record<State, number>, slots: number): State[] {
  const total = stateNames.reduce((sum, name) => sum + counts[name], 0);
  if (!total) return [];
  const sizes = stateNames.map((name) =>
    counts[name] ? Math.max(1, Math.round((counts[name] / total) * slots)) : 0,
  );
  // The largest one takes up what rounding left over.
  const spare = slots - sizes.reduce((sum, size) => sum + size, 0);
  sizes[sizes.indexOf(Math.max(...sizes))]! += spare;
  return stateNames.flatMap((name, i) => Array<State>(sizes[i]!).fill(name));
}

export function analyze(panel: AdminPanel, range: number, now = new Date()) {
  const days = lastDays(range, 0, now);
  const first = days[0]!;
  const earlier = lastDays(range, range, now)[0]!;
  const dated = panel.scans.map((scan) => ({ ...scan, day: dayOf(scan.at) }));
  const scans = dated.filter(({ day }) => day >= first);
  const before = dated.filter(({ day }) => day >= earlier && day < first);
  const joined = panel.users.flatMap(({ createdAt }) =>
    createdAt ? dayOf(createdAt) : [],
  );
  const people = (list: AdminScan[]) =>
    new Set(list.map(({ userId }) => userId)).size;

  const hours = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const { at } of scans) {
    const time = new Date(at);
    // Monday first.
    hours[(time.getDay() + 6) % 7]![time.getHours()]!++;
  }

  // Everyone who joined earlier or at an unknown time was there at the start.
  let users = panel.users.length - joined.filter((day) => day >= first).length;

  const has = (test: (scan: AdminScan) => boolean) => {
    const ids = new Set(panel.scans.filter(test).map(({ userId }) => userId));
    return panel.users.filter(({ id }) => ids.has(id)).length;
  };

  // Calls are counted by UTC day and kept for 30 of them.
  const kept = Math.min(range, 30);
  const callDays = Array.from({ length: kept }, (_, i) =>
    new Date(now.getTime() - (kept - 1 - i) * 86_400_000)
      .toISOString()
      .slice(0, 10),
  );
  const tools = new Map<string, number>();
  const calls = callDays.map((day) => {
    let count = 0;
    for (const [tool, used] of Object.entries(panel.calls[day] ?? {})) {
      count += used;
      tools.set(tool, (tools.get(tool) ?? 0) + used);
    }
    return { day, count };
  });

  return {
    scans,
    counts: countStates(scans),
    success: successRate(scans),
    people: people(scans),
    joined: joined.filter((day) => day >= first).length,
    before: {
      scans: before.length,
      success: successRate(before),
      people: people(before),
      joined: joined.filter((day) => day >= earlier && day < first).length,
    },
    days: days.map((day) => {
      const added = joined.filter((at) => at === day).length;
      users += added;
      return {
        day,
        counts: countStates(scans.filter((scan) => scan.day === day)),
        added,
        users,
      };
    }),
    hours,
    sites: rank(scans, ({ site }) => site),
    active: rank(scans, ({ userId }) => userId),
    problems: rank(scans, ({ failure }) => failure),
    /** Of everyone with an account, whenever they did it. */
    journey: [
      { step: "Signed up", count: panel.users.length },
      { step: "Scanned a website", count: has(() => true) },
      { step: "Got a result", count: has((s) => s.status === "completed") },
      { step: "Shared it", count: has((s) => s.shared) },
      { step: "Read by a coding tool", count: has((s) => s.calls > 0) },
    ],
    calls,
    tools: [...tools].sort((a, b) => b[1] - a[1]),
  };
}
export type Analysis = ReturnType<typeof analyze>;
