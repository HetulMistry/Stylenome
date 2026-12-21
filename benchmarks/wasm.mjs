import assert from "node:assert/strict";
import { median, medianBackend } from "../packages/dna/src/median.ts";

const baselineOnly = process.argv.includes("--typescript-only");
const rounds = 9;
const middle = (items) =>
  items.toSorted((a, b) => a - b)[Math.floor(items.length / 2)];

function measure(backend, values, expected, calls) {
  process.env.STYLENOME_WASM = backend === "wasm" ? "1" : "0";
  assert.equal(medianBackend(values.length), backend);
  let sum = 0;
  const start = performance.now();
  for (let i = 0; i < calls; i++) sum += median(values);
  const elapsed = performance.now() - start;
  // Fixtures use exact binary fractions, including the accumulated result.
  assert.equal(sum, expected * calls);
  return (elapsed * 1000) / calls;
}

console.log(
  "### Spacing median benchmark (" +
    process.version +
    ", " +
    process.platform +
    " " +
    process.arch +
    ")",
);
if (!baselineOnly) {
  const cold = measure("wasm", Array(512).fill(8), 8, 1);
  console.log(
    "First WASM call including module load took " + cold.toFixed(1) + " µs.",
  );
}
console.log("\n| Input | Samples | TypeScript µs | WASM µs | TS / WASM |");
console.log("|---|---:|---:|---:|---:|");
for (const size of [512, 4097, 65536]) {
  for (const shape of ["spacing", "fractional", "sorted"]) {
    let seed = 42;
    const values = Array.from({ length: size }, (_, i) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      if (shape === "sorted") return (i + 1) / 512;
      if (shape === "spacing") return 4 * (1 + (seed >>> 29));
      return (1 + (seed >>> 16)) / 512;
    });
    const original = [...values];
    const expected = middle(values);
    const calls = Math.ceil(131072 / size);
    const times = { typescript: [], wasm: [] };
    const order = baselineOnly ? ["typescript"] : ["typescript", "wasm"];
    for (let round = -1; round < rounds; round++) {
      for (const backend of order.reverse()) {
        const us = measure(backend, values, expected, calls);
        if (round >= 0) times[backend].push(us);
        assert.deepEqual(values, original);
      }
    }
    const ts = middle(times.typescript);
    const wasm = middle(times.wasm);
    console.log(
      `| ${shape} | ${size} | ${ts.toFixed(2)} | ${wasm?.toFixed(2) ?? "—"} | ${baselineOnly ? "—" : (ts / wasm).toFixed(2) + "×"} |`,
    );
  }
}
