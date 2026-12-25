import type { LibraryItem } from "@stylenome/api-client";
import { expect, it } from "vitest";
import { indexInks } from "../../apps/web/app/dashboard/inks.js";

const design = (id: string, palette: string[]) =>
  ({ id, palette }) as LibraryItem;

it("merges near colors, runs neutrals before hues and skips unknown values", () => {
  const inks = indexInks([
    design("a", ["#0070f3", "#ffffff", "#fafafa", "transparent"]),
    design("b", ["#FFFFFF", "#111111", "#e02020"]),
  ]);
  expect(inks.map(({ hex, designs }) => [hex, designs.length])).toEqual([
    ["#111111", 1],
    ["#ffffff", 2],
    ["#e02020", 1],
    ["#0070f3", 1],
  ]);
});

it("keeps the most used colors when a library has too many", () => {
  const greys = Array.from({ length: 8 }, (_, r) =>
    (r * 32).toString(16).padStart(2, "0"),
  );
  const many = greys.flatMap((r) => greys.map((g) => `#${r}${g}00`));
  const inks = indexInks([design("a", many), design("b", [many.at(-1)!])]);
  expect(inks).toHaveLength(36);
  expect(inks.some(({ hex }) => hex === many.at(-1))).toBe(true);
});
