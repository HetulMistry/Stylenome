import { expect, it } from "vitest";
import type { AdminPanel, AdminScan } from "@stylenome/api-client";
import {
  analyze,
  lastDays,
  share,
  successRate,
} from "../../apps/web/app/admin/stats.js";

const now = new Date(2027, 0, 20, 15, 30);
const at = (daysAgo: number, hour = 10) =>
  new Date(2027, 0, 20 - daysAgo, hour).toISOString();
const scan = (daysAgo: number, more: Partial<AdminScan> = {}): AdminScan => ({
  id: `${daysAgo}`,
  userId: "ada",
  site: "shop.example",
  status: "completed",
  failure: null,
  at: at(daysAgo),
  shared: false,
  link: null,
  calls: 0,
  repeats: null,
  ...more,
});
const user = (id: string, createdAt: string | null) => ({
  id,
  email: `${id}@example.com`,
  name: id,
  createdAt,
  lastLoginAt: null,
  sessions: 0,
  designs: 0,
  ban: null,
  warnings: [],
  note: "",
});
const panel = (more: Partial<AdminPanel>): AdminPanel => ({
  users: [],
  scans: [],
  mashups: [],
  sessions: [],
  site: {
    signUpsPaused: false,
    scansPaused: false,
    announcement: "",
    blockedSites: [],
  },
  calls: {},
  activity: [],
  totals: { designs: 0, running: 0, queued: 0, failed: 0 },
  limits: null,
  server: {
    version: "1",
    uptime: 1,
    disk: { free: 1, total: 2 },
    memory: { free: 1, total: 2 },
  },
  ...more,
});

it("compares a range with the one before it", () => {
  const data = analyze(
    panel({
      users: [user("old", null), user("ada", at(6)), user("bo", at(7))],
      scans: [
        scan(0, { calls: 2, shared: true }),
        scan(6, { userId: "bo", status: "failed", failure: "No answer" }),
        scan(7),
        scan(13),
        scan(14),
      ],
    }),
    7,
    now,
  );
  expect(data.days).toHaveLength(7);
  expect([data.scans.length, data.before.scans]).toEqual([2, 2]);
  expect([data.success, data.before.success]).toEqual([0.5, 1]);
  expect([data.people, data.before.people]).toEqual([2, 1]);
  expect([data.joined, data.before.joined]).toEqual([1, 1]);
  // An account of unknown age counts from the start.
  expect(data.days[0]).toMatchObject({ added: 1, users: 3 });
  expect(data.days.at(-1)!.counts.completed).toBe(1);
  // 20 January 2027 is a Wednesday.
  expect(data.hours[2]![10]).toBe(1);
  expect(data.problems).toEqual([["No answer", 1]]);
  expect(data.journey.map(({ count }) => count)).toEqual([3, 2, 1, 1, 1]);
});

it("adds up tool calls by UTC day, for 30 days at most", () => {
  const day = now.toISOString().slice(0, 10);
  const data = analyze(
    panel({ calls: { [day]: { get_tokens: 2, "DESIGN.md": 3 } } }),
    90,
    now,
  );
  expect(data.calls).toHaveLength(30);
  expect(data.calls.at(-1)).toEqual({ day, count: 5 });
  expect(data.tools[0]).toEqual(["DESIGN.md", 3]);
});

it("keeps a rare outcome visible and fills every slot", () => {
  const counts = {
    completed: 999,
    warning: 1,
    failed: 1,
    scanning: 0,
    queued: 0,
  };
  const deck = share(counts, 33);
  expect(deck).toHaveLength(33);
  expect(deck.filter((state) => state === "failed")).toHaveLength(1);
  expect(share({ ...counts, completed: 0, warning: 0, failed: 0 }, 33)).toEqual(
    [],
  );
  expect(successRate([scan(0, { status: "queued" })])).toBeNull();
});

it("crosses a month without skipping a day", () => {
  expect(lastDays(3, 0, new Date(2027, 2, 1, 0, 5))).toEqual([
    "2027-02-27",
    "2027-02-28",
    "2027-03-01",
  ]);
});
