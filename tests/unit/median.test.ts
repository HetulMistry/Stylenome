import { expect, it, vi } from "vitest";
import { median, medianBackend } from "../../packages/dna/src/median.js";

it("only dispatches eligible samples to an explicitly enabled kernel", () => {
  try {
    vi.stubEnv("STYLENOME_WASM", "0");
    expect(medianBackend(512)).toBe("typescript");
    vi.stubEnv("STYLENOME_WASM", "1");
    expect([511, 512, 65536, 65537].map(medianBackend)).toEqual([
      "typescript",
      "wasm",
      "wasm",
      "typescript",
    ]);
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each([0, 1, 10, 511, 512, 513, 65536, 65537])(
  "preserves upper median for %i samples",
  (length) => {
    const values = Array.from({ length }, (_, i) => ((i * 37) % 119) / 8);
    const original = [...values];
    expect(median(values)).toBe(
      [...values].sort((a, b) => a - b)[Math.floor(length / 2)] ?? 0,
    );
    expect(values).toEqual(original);
  },
);
