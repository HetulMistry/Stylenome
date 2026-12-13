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

  it("normalizes opaque RGB observations while preserving unsupported values at the observation layer", () => {
    expect(normalizeColor("rgb(41, 77, 196)")).toBe("#294dc4");
    expect(normalizeColor("rgb(256, 0, 0)")).toBeUndefined();
    expect(normalizeColor("rgba(0, 0, 0, 0)")).toBeUndefined();
    expect(
      designSystemSchema.safeParse({ schemaVersion: "9000" }).success,
    ).toBe(false);
  });
});
