import type { LibraryItem } from "@stylenome/api-client";
import { expect, it } from "vitest";
import {
  activity,
  nextSteps,
  readablePairs,
  usageByDay,
  usageByTool,
} from "../../apps/web/app/dashboard/insights.js";

const now = Date.parse("2026-06-20T12:00:00Z");
const design = (item: Partial<LibraryItem>) =>
  ({
    id: "a",
    kind: "scan",
    name: "A",
    status: "completed",
    saved: true,
    link: "/a",
    createdAt: "2026-06-19T00:00:00Z",
    ...item,
  }) as LibraryItem;

it("adds up calls by day and tool, and drops days outside the window", () => {
  const usage = {
    lastAt: "2026-06-20T00:00:00Z",
    days: {
      "2026-06-20": { get_tokens: 2, check_css: 1 },
      "2026-06-07": { get_tokens: 1 },
      "2026-06-06": { get_tokens: 50 },
    },
  };
  const items = [design({ usage }), design({ usage }), design({})];
  const days = usageByDay(items, now);
  expect(days).toHaveLength(14);
  expect(days[0]).toEqual({ day: "2026-06-07", calls: 2 });
  expect(days.at(-1)).toEqual({ day: "2026-06-20", calls: 6 });
  expect(usageByTool(items, now)).toEqual([
    ["get_tokens", 6],
    ["check_css", 2],
  ]);
});

it("suggests a retry first and nothing when all is done", () => {
  const share = { createdAt: "2026-06-19T01:00:00Z", link: "", mcp: "" };
  expect(nextSteps([design({ share })], now)).toEqual([]);
  expect(nextSteps([], now)).toEqual([]);
  const steps = nextSteps(
    [
      design({ createdAt: "2026-05-01T00:00:00Z" }),
      design({ name: "B", status: "failed", link: null }),
    ],
    now,
  );
  expect(steps.map(({ title }) => title)).toEqual([
    "Retry B",
    "Connect a coding tool",
    "Rescan A",
  ]);
});

it("lists stored events newest first and skips missing times", () => {
  const items = [
    design({ rescannedAt: "2026-06-20T01:00:00Z" }),
    { id: "b", kind: "mashup", name: "B" } as LibraryItem,
  ];
  expect(activity(items).map(({ kind }) => kind)).toEqual([
    "rescanned",
    "scanned",
  ]);
});

it("offers only pairs that pass AA", () => {
  expect(
    readablePairs(["#ffffff", "#000000", "#eeeeee", "oops"], 6).map(
      ({ back, text }) => [back, text],
    ),
  ).toEqual([
    ["#ffffff", "#000000"],
    ["#000000", "#eeeeee"],
  ]);
});
