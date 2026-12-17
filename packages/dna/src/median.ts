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

/** Spacing samples are finite CSS pixel measurements. Keep the upper middle on ties. */
export function median(values: number[]): number {
  if (!values.length) return 0;
  if (
    process.env.STYLENOME_WASM === "1" &&
    values.length >= 512 &&
    values.length <= 65536
  ) {
    kernel ??= load();
    new Float64Array(kernel.memory.buffer, kernel.input(), values.length).set(
      values,
    );
    return kernel.median(values.length);
  }
  return Float64Array.from(values).sort()[Math.floor(values.length / 2)]!;
}
