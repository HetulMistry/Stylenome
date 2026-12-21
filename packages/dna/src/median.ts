import { readFileSync } from "node:fs";

interface Kernel {
  input(): number;
  memory: WebAssembly.Memory;
  median(length: number): number;
}

let kernel: Kernel | undefined;
function load() {
  const bytes = readFileSync(new URL("../wasm/median.wasm", import.meta.url));
  const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  return instance.exports as unknown as Kernel;
}

function typescriptMedian(values: number[]): number {
  if (!values.length) return 0;
  return Float64Array.from(values).sort()[Math.floor(values.length / 2)]!;
}

function wasmMedian(values: number[]): number {
  kernel ??= load();
  new Float64Array(kernel.memory.buffer, kernel.input(), values.length).set(
    values,
  );
  return kernel.median(values.length);
}

/** Expose the actual dispatch decision to parity tests and the benchmark. */
export function medianBackend(length: number) {
  return process.env.STYLENOME_WASM === "1" && length >= 512 && length <= 65536
    ? "wasm"
    : "typescript";
}

/** Spacing samples are finite CSS pixel measurements. Keep the upper middle on ties. */
export function median(values: number[]): number {
  return medianBackend(values.length) === "wasm"
    ? wasmMedian(values)
    : typescriptMedian(values);
}
