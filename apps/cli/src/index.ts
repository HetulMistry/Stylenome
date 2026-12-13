#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import {
  chromiumExecutable,
  resolveFixture,
  scanFixture,
} from "@stylenome/core";
import { LocalStorage } from "@stylenome/storage";

const info = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };
const help = `Stylenome

  stylenome scan [--url https://stylenome.test/] [--out ./data]
      Render the bundled fixture and save JSON, CSS and PNG artifacts.
  stylenome export <artifact-key> [--from ./data]
      Print an existing JSON or CSS artifact.
  stylenome doctor
      Check Node.js and the Playwright Chromium installation.
  stylenome config
      Print the default fixture URL and output directory.
  stylenome --version
  stylenome --help`;

try {
  const [command = "--help", ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") {
    console.log(help);
  } else if (command === "--version" || command === "-v") {
    console.log(info.version);
  } else if (command === "doctor") {
    console.log(`Node ${process.versions.node}`);
    const executable = chromiumExecutable();
    try {
      await access(executable);
      console.log(`Chromium executable found at ${executable}`);
    } catch {
      throw new Error(
        "Chromium is missing. Run pnpm exec playwright install chromium.",
      );
    }
  } else if (command === "config") {
    console.log(
      JSON.stringify(
        {
          mode: "single-page",
          source: "https://stylenome.test/",
          output: resolve("data"),
          ai: "disabled",
        },
        null,
        2,
      ),
    );
  } else if (command === "scan") {
    const { values } = parseArgs({
      args,
      options: {
        url: { type: "string", default: "https://stylenome.test/" },
        out: { type: "string", default: "./data" },
      },
    });
    const fixture = resolveFixture(values.url);
    const directory = resolve(values.out);
    const id = randomUUID();
    const { artifacts } = await scanFixture({
      id,
      url: fixture.url,
      storage: new LocalStorage(directory),
    });
    console.log(JSON.stringify({ id, directory, artifacts }, null, 2));
  } else if (command === "export") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { from: { type: "string", default: "./data" } },
    });
    const [key] = positionals;
    if (positionals.length !== 1 || !key || !/\.(?:json|css)$/.test(key)) {
      throw new Error("Provide one JSON or CSS artifact key.");
    }
    process.stdout.write(await new LocalStorage(resolve(values.from)).get(key));
  } else {
    throw new Error(`Unknown command: ${command}. See stylenome --help.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
