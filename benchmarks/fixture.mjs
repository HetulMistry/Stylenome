import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const output = await mkdtemp(join(tmpdir(), "stylenome-benchmark-"));
try {
  for (let run = 1; run <= 3; run++) {
    const start = performance.now();
    const { stdout } = await promisify(execFile)(process.execPath, [
      "apps/cli/dist/index.js",
      "scan",
      "--out",
      output,
    ]);
    console.log(
      JSON.stringify({
        run,
        elapsedMs: Math.round(performance.now() - start),
        artifacts: JSON.parse(stdout).artifacts,
      }),
    );
  }
} finally {
  await rm(output, { recursive: true, force: true });
}
