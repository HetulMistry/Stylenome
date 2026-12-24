#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import {
  access,
  appendFile,
  mkdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import {
  captureMotion,
  describeExperience,
  chromiumExecutable,
  contentNotice,
  defaultScrapePages,
  motionFiles,
  renderPage,
  renderReport,
  resolveFixture,
  scanFixture,
  scrapeSite,
} from "@stylenome/core";
import { LocalStorage } from "@stylenome/storage";

const info = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };
const help = `Stylenome

  stylenome scan [--url https://stylenome.test/] [--out ./data]
      Render the bundled fixture and save JSON, CSS and PNG artifacts.
  stylenome scrape <url> [--out ./scrape] [--max-pages 500]
      Crawl a public website and save all of its text and HTML.
  stylenome motion <url> [--out ./motion] [--pages 1]
      Rebuild a public website's animations, transitions and interactions.
  stylenome export <artifact-key> [--from ./data]
      Print an existing JSON or CSS artifact.
  stylenome doctor
      Check Node.js and the Playwright Chromium installation.
  stylenome config
      Print the default fixture URL and output directory.
  stylenome --version
  stylenome --help`;

function website(positionals: string[], pages: string, flag: string) {
  const [url] = positionals;
  const maxPages = Number(pages);
  if (positionals.length !== 1 || !url)
    throw new Error("Provide one website address.");
  if (!Number.isInteger(maxPages) || maxPages < 1)
    throw new Error(`${flag} must be a positive whole number.`);
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  return { target, maxPages };
}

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
        "Chromium is missing. Run bun run playwright install chromium.",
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
  } else if (command === "scrape") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        out: { type: "string", default: "./scrape" },
        "max-pages": {
          type: "string",
          default: String(defaultScrapePages),
        },
      },
    });
    const { target, maxPages } = website(
      positionals,
      values["max-pages"],
      "--max-pages",
    );
    const folder = join(
      resolve(values.out),
      `${new URL(target).hostname}-${Date.now()}`,
    );
    await mkdir(join(folder, "pages"), { recursive: true });
    const content = join(folder, "CONTENT.md");
    await writeFile(content, `# ${target}\n\n${contentNotice}\n\n`);
    let count = 0;
    const report = await scrapeSite({
      url: target,
      maxPages,
      progress: ({ url, read, queued }) =>
        console.error(`${read} read, ${queued} waiting: ${url}`),
      onPage: async (page, html) => {
        const name = join(folder, "pages", String(++count).padStart(4, "0"));
        const text = renderPage(page);
        await writeFile(`${name}.md`, text);
        await writeFile(`${name}.html`, html.rendered);
        await writeFile(`${name}.source.html`, html.server);
        await appendFile(content, `${text}\n`);
      },
    });
    await appendFile(content, renderReport(report));
    await writeFile(
      join(folder, "report.json"),
      JSON.stringify({ schemaVersion: "1", ...report }, null, 2),
    );
    console.log(
      JSON.stringify(
        {
          folder,
          pages: report.pages.length,
          failed: report.failed.length,
          blockedByRobots: report.blockedByRobots.length,
          unread: report.unread.length,
        },
        null,
        2,
      ),
    );
  } else if (command === "motion") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        out: { type: "string", default: "./motion" },
        pages: { type: "string", default: "1" },
      },
    });
    const { target, maxPages } = website(positionals, values.pages, "--pages");
    const report = await captureMotion({
      url: target,
      maxPages,
      progress: (step) => console.error(step),
    });
    const folder = join(
      resolve(values.out),
      `${new URL(target).hostname}-${Date.now()}`,
    );
    await mkdir(folder, { recursive: true });
    for (const [name, body] of Object.entries(motionFiles(report)))
      await writeFile(join(folder, name), body);
    console.log(
      JSON.stringify(
        {
          folder,
          animations: report.tracks.length,
          character: describeExperience(report).character,
          scene: report.schemaVersion === "2" && Boolean(report.stage),
          libraries: report.libraries,
          notes: report.notes,
        },
        null,
        2,
      ),
    );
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
