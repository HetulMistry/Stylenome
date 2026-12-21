import { setTimeout as wait } from "node:timers/promises";
import { expect, it } from "vitest";
import { internStrings } from "../../packages/core/src/intern.js";
import { readInOrder } from "../../packages/core/src/lanes.js";

/** Follows links from page 1. Later pages answer first when `delay` says so. */
async function crawl(lanes: number, delay: (page: number) => number) {
  const links: Record<number, number[]> = { 1: [4, 5], 2: [6], 3: [7, 8] };
  const queue = [1, 2, 3];
  const order: number[] = [];
  let open = 0;
  let most = 0;
  await readInOrder({
    lanes: Array.from({ length: lanes }, (_, lane) => lane),
    next: (pending) => (order.length + pending < 7 ? queue.shift() : undefined),
    read: async (_lane, page) => {
      most = Math.max(most, ++open);
      await wait(delay(page));
      open--;
      if (page === 5) throw new Error("unreachable");
      return links[page] ?? [];
    },
    commit: (page, result) => {
      if (result.status === "rejected") return;
      order.push(page);
      queue.push(...result.value);
    },
  });
  return { order, most };
}

it("reads pages side by side and keeps the order of a single reader", async () => {
  const single = await crawl(1, () => 1);
  expect(single).toEqual({ order: [1, 2, 3, 4, 6, 7, 8], most: 1 });
  for (const delay of [
    (page: number) => 40 - page * 4,
    (page: number) => page * 4,
  ]) {
    const { order, most } = await crawl(3, delay);
    expect(order).toEqual(single.order);
    expect(most).toBe(3);
  }
});

it("stops when a commit throws", async () => {
  await expect(
    readInOrder({
      lanes: [1, 2],
      next: () => 1,
      read: async () => {},
      commit: () => {
        throw new Error("cancelled");
      },
    }),
  ).rejects.toThrow("cancelled");
});

it("shares repeated strings without changing a capture", () => {
  const capture = () => [
    { font: ["A", "rial"].join(""), padding: [1, 2], none: null, on: true },
  ];
  const intern = internStrings();
  intern(capture());
  expect(intern(capture())).toEqual(capture());
});
