import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fixtureUrl } from "@stylenome/contracts";
import { withFixturePage } from "@stylenome/browser";
import { resolveFixture } from "@stylenome/crawler";
import { scanFixture } from "@stylenome/core";
import { designSystemSchema } from "@stylenome/design-schema";
import { LocalStorage } from "@stylenome/storage";

it("renders the fixture and persists evidence-backed exports and its screenshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "stylenome-fixture-"));
  try {
    const storage = new LocalStorage(root);
    const id = randomUUID();
    const stages: string[] = [];
    const result = await scanFixture({
      id,
      url: fixtureUrl,
      storage,
      progress: async (stage) => {
        stages.push(stage);
      },
    });
    expect(stages).toEqual(["rendering", "extracting", "analyzing"]);
    expect(result.artifacts).toHaveLength(3);
    const saved = designSystemSchema.parse(
      JSON.parse((await storage.get(`${id}.json`)).toString()),
    );
    expect(saved.snapshot.metadata.title).toBe("Fixture Studio");
    const accent = saved.colors.find(({ value }) => value === "#294dc4");
    expect(accent?.evidenceIds).toHaveLength(1);
    expect(
      saved.snapshot.observations.find(
        ({ id }) => id === accent?.evidenceIds[0],
      )?.tag,
    ).toBe("button");
    expect(saved.typography).toContainEqual(
      expect.objectContaining({ property: "font-size", value: "32px" }),
    );
    expect((await storage.get(`${id}.css`)).toString()).toContain(
      "--observed-color-294dc4: #294dc4",
    );
    expect((await storage.get(`${id}.png`)).subarray(1, 4).toString()).toBe(
      "PNG",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("blocks browser navigation outside the bundled fixture", async () => {
  const signal = AbortSignal.timeout(25_000);
  await withFixturePage(
    resolveFixture(fixtureUrl),
    async (page) => {
      await expect(page.goto("http://127.0.0.1/")).rejects.toThrow();
    },
    signal,
  );
});
