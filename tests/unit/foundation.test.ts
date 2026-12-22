import { describe, expect, it } from "vitest";
import { canTransition, fixtureUrl } from "@stylenome/contracts";
import { databaseUrl, loadConfig } from "@stylenome/config";
import { readMetadata, resolveFixture } from "@stylenome/crawler";
import { designSystemSchema } from "@stylenome/design-schema";
import { normalizeColor } from "@stylenome/intelligence";

describe("foundation contracts", () => {
  it("bounds the worker config and validates the database scheme", () => {
    expect(loadConfig({}).WORKER_CONCURRENCY).toBe(1);
    expect(() => loadConfig({ WORKER_CONCURRENCY: "5" })).toThrow();
    expect(() => databaseUrl({ DATABASE_URL: "file:///database" })).toThrow();
  });

  it("permits only defined scan transitions", () => {
    expect(canTransition("queued", "rendering")).toBe(true);
    expect(canTransition("queued", "completed")).toBe(false);
    expect(canTransition("completed", "rendering")).toBe(false);
  });

  it("reads declared metadata from an exact fixture source", () => {
    const fixture = resolveFixture(fixtureUrl);
    expect(readMetadata(fixture.html, fixture.url)).toMatchObject({
      title: "Fixture Studio",
      canonical: fixtureUrl,
      assets: ["https://stylenome.test/mark.svg"],
    });
  });

  it("decodes metadata, keeps the first match and filters invalid assets", () => {
    const html = `<title>A &amp; B</title>
      <meta name="description" content="One &amp; two">
      <meta name="description" content="Other">
      <link rel="icon" href="data:,invalid">
      <meta property="og:image" content="/cover.png">`;
    expect(readMetadata(html, fixtureUrl)).toEqual({
      title: "A & B",
      description: "One & two",
      canonical: null,
      assets: ["https://stylenome.test/cover.png"],
    });
  });

  it.each([
    ["oklch(0.627955 0.257683 29.2339)", "#ff0000"],
    ["oklab(0.452014 -0.032457 -0.311528)", "#0000ff"],
    ["lab(54.2905 80.8049 69.891)", "#ff0000"],
    ["lab(100 0 0)", "#ffffff"],
    ["lch(29.5683 131.201 301.364)", "#0000ff"],
    ["color(srgb 0.2 0.4 0.6)", "#336699"],
    ["oklch(0.5 0.1 20 / 0.5)", undefined],
  ])("normalizes the modern color %s", (value, hex) => {
    expect(normalizeColor(value)).toBe(hex);
  });

  it("normalizes opaque RGB observations while preserving unsupported values at the observation layer", () => {
    expect(normalizeColor("rgb(41, 77, 196)")).toBe("#294dc4");
    expect(normalizeColor("rgb(256, 0, 0)")).toBeUndefined();
    expect(normalizeColor("rgba(0, 0, 0, 0)")).toBeUndefined();
    expect(
      designSystemSchema.safeParse({ schemaVersion: "9000" }).success,
    ).toBe(false);
  });
});
