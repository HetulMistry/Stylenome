import { expect, it } from "vitest";
import {
  contrast,
  presets,
  sanitize,
  tokens,
} from "../../apps/web/app/ui/themes/palette.js";

it("keeps text readable in every preset and in awkward custom palettes", () => {
  const awkward = [
    { name: "grey", accent: "#808080", bg: "#808080" },
    { name: "loud", accent: "#ffff00", bg: "#ffffff" },
    { name: "ink", accent: "#000000", bg: "#000000" },
  ].map((theme) => sanitize(theme)!);
  for (const theme of [...presets, ...awkward]) {
    const color = tokens(theme);
    const on = (name: string) =>
      contrast(color[name]!, color["--color-background"]!);
    for (const name of [
      "--color-foreground",
      "--color-muted",
      "--color-soft-text",
      "--color-accent",
      "--color-danger",
    ])
      expect(on(name), `${theme.name} ${name}`).toBeGreaterThanOrEqual(4.4);
  }
});

it("accepts only complete six-digit colors and derives the base", () => {
  expect(sanitize({ accent: "#fff", bg: "#000000" })).toBeNull();
  expect(sanitize({ accent: "red;}", bg: "#000000" })).toBeNull();
  expect(
    sanitize({ base: "light", accent: "#FF8800", background: "#101010" }),
  ).toMatchObject({ base: "dark", accent: "#ff8800", bg: "#101010" });
});
