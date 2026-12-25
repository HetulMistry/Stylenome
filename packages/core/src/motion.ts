import { withPublicSite } from "@stylenome/browser";
import { allowedByRobots, choosePages, sitePage } from "@stylenome/dna";
import { DomainError } from "@stylenome/errors";
import {
  buildLinks,
  buildMotion,
  buildStage,
  findLibraries,
  findTargets,
  installRecorder,
  installStage,
} from "@stylenome/motion";
import type {
  MotionReport,
  Phase,
  RawCapture,
  RawElement,
  RawLinks,
  Recorder,
  SceneStage,
  Trigger,
} from "@stylenome/motion";
import { normalizeUrl } from "@stylenome/security";
import type { resolvePublicDestination } from "@stylenome/security";
import { recordStage } from "./stage.js";
import { discover, loadPage, pageLinks } from "./visit.js";
import type { Page } from "./visit.js";

export const maxMotionPages = 5;

export interface MotionOptions {
  url: string;
  maxPages?: number;
  progress?: (step: string) => void;
  signal?: AbortSignal;
  resolve?: typeof resolvePublicDestination;
}

const recorder = (
  page: Page,
  method: "take" | "snapshot" | "changes",
  target = -1,
) =>
  page.evaluate(
    ([name, index]) =>
      (Reflect.get(window, "__snMotion") as Recorder)[name](
        index,
      ) as RawCapture,
    [method, target] as const,
  );

async function open(page: Page, url: string, signal?: AbortSignal) {
  return (await loadPage(page, url, signal)).status;
}

/** Scrolls slowly enough for reveal effects to start and be recorded. */
async function scroll(page: Page, signal: AbortSignal) {
  const height = page.viewportSize()!.height;
  for (let step = 0; step < 50; step++) {
    signal.throwIfAborted();
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, height * 0.5);
    await page.waitForTimeout(350);
    if (step > 1 && (await page.evaluate(() => window.scrollY)) === before)
      break;
  }
  await page.waitForTimeout(800);
}

/**
 * Visits fixed scroll and pointer positions, some of them twice, and reads the
 * page at each. What follows the input is the same on both visits.
 */
async function sweep(
  page: Page,
  signal: AbortSignal,
  progress: (step: string) => void,
) {
  const view = page.viewportSize()!;
  const sample = (kind: "idle" | "scroll" | "pointer", x = 0, y = 0) =>
    page.evaluate(
      ([kind, x, y]) =>
        (Reflect.get(window, "__snMotion") as Recorder).sample(kind, x, y),
      [kind, x, y] as const,
    );
  const to = (top: number) =>
    page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), top);
  await page.mouse.move(view.width / 2, view.height / 2);
  await to(0);
  await page.waitForTimeout(800);
  for (let i = 0; i < 3; i++) {
    await sample("idle");
    await page.waitForTimeout(350);
  }
  progress("Checking what follows the pointer");
  for (const [x, y] of [
    [0, 0],
    [-0.8, 0],
    [0.8, 0],
    [0, -0.8],
    [0, 0.8],
    [0, 0],
  ] as const) {
    signal.throwIfAborted();
    await page.mouse.move(
      ((x + 1) / 2) * view.width,
      ((y + 1) / 2) * view.height,
      { steps: 4 },
    );
    await page.waitForTimeout(700);
    await sample("pointer", x, y);
  }
  progress("Checking what follows scrolling");
  const length = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  if (length > 50) {
    const count = Math.min(48, Math.ceil(length / (view.height * 0.25)));
    const stops = Array.from({ length: count + 1 }, (_, i) =>
      Math.round((length * i) / count),
    );
    const again = [0.75, 0.4, 0].map(
      (part) => stops[Math.round(count * part)]!,
    );
    for (const [i, top] of [...stops, ...again].entries()) {
      signal.throwIfAborted();
      await to(top);
      // Smoothed effects lag behind, and a long jump needs time to arrive.
      await page.waitForTimeout(i > count ? 1_200 : 220);
      await sample("scroll", top);
    }
  }
  return page.evaluate(() =>
    (Reflect.get(window, "__snMotion") as Recorder).samples(),
  );
}

/** Adds a picture to the elements that moved, so the replay shows the real ones. */
async function picture(
  page: Page,
  elements: RawElement[],
  signal: AbortSignal,
) {
  const end = Date.now() + 20_000;
  const shots = new Map<string, string | undefined>();
  const large = elements
    .filter(({ width, height }) => width >= 16 && height >= 16)
    .sort((a, b) => b.width * b.height - a.width * a.height);
  for (const element of large) {
    if (shots.size >= 48 || Date.now() > end) break;
    signal.throwIfAborted();
    if (shots.has(element.selector) || element.selector.includes("::"))
      continue;
    shots.set(element.selector, undefined);
    try {
      const shot = await page
        .locator(element.selector)
        .first()
        .screenshot({ type: "jpeg", quality: 60, timeout: 1_500 });
      if (shot.length < 160_000)
        shots.set(
          element.selector,
          `data:image/jpeg;base64,${shot.toString("base64")}`,
        );
    } catch {
      signal.throwIfAborted();
      // Hidden or removed by now. The replay falls back to a drawn box.
    }
  }
  for (const element of elements) {
    const image = shots.get(element.selector);
    if (image) element.image = image;
  }
}

/**
 * Plays one page the way a visitor would: load, scroll, point, tab and click.
 * Whatever moves is recorded under the action that caused it.
 */
async function recordPage(
  page: Page,
  path: string,
  signal: AbortSignal,
  progress: (step: string) => void,
) {
  const phases: Phase[] = [];
  const add = (
    trigger: Trigger,
    capture: RawCapture,
    control: string | null = null,
    release?: RawCapture,
  ) =>
    phases.push({
      page: path,
      trigger,
      control,
      capture,
      ...(release ? { release } : {}),
    });

  progress(`Watching ${path} load`);
  await page.waitForTimeout(2_500);
  add("load", await recorder(page, "take"));
  const libraries = await page.evaluate(findLibraries);

  progress(`Scrolling ${path}`);
  await scroll(page, signal);
  add("scroll", await recorder(page, "take"));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(800);

  const targets = await page.evaluate(findTargets, { hover: 30, click: 12 });
  const home = page.url();
  const end = Date.now() + 90_000;
  for (const { index, label, hover, click } of targets) {
    signal.throwIfAborted();
    if (Date.now() > end) break;
    progress(`Trying "${label}" on ${path}`);
    const element = page.locator(`[data-sn-target="${index}"]`);
    try {
      await element.scrollIntoViewIfNeeded({ timeout: 1_000 });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(150);
      if (hover) {
        await recorder(page, "take");
        await recorder(page, "snapshot", index);
        await element.hover({ timeout: 1_000 });
        await page.waitForTimeout(700);
        const hoverIn = await recorder(page, "changes", index);
        await recorder(page, "snapshot", index);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(500);
        add("hover", hoverIn, label, await recorder(page, "changes", index));

        await recorder(page, "take");
        await recorder(page, "snapshot", index);
        // A key press first, so that focus() counts as keyboard focus.
        await page.keyboard.press("Shift");
        await element.focus({ timeout: 1_000 });
        await page.waitForTimeout(500);
        const focusIn = await recorder(page, "changes", index);
        await recorder(page, "snapshot", index);
        await element.blur({ timeout: 1_000 });
        await page.waitForTimeout(400);
        add("focus", focusIn, label, await recorder(page, "changes", index));
      }
      if (click) {
        await recorder(page, "take");
        await recorder(page, "snapshot");
        await element.click({ timeout: 1_000 });
        // Still hovered, so look only after the pointer has left.
        await page.mouse.move(0, 0);
        await page.waitForTimeout(1000);
        if (page.url().split("#")[0] !== home.split("#")[0]) {
          await open(page, home);
          break;
        }
        const opened = await recorder(page, "changes");
        await recorder(page, "snapshot");
        // Close it again, so the next control starts from the same page.
        await element.click({ timeout: 1_000 }).catch(() => {});
        await page.keyboard.press("Escape");
        await page.mouse.move(0, 0);
        await page.waitForTimeout(600);
        add("click", opened, label, await recorder(page, "changes"));
      }
    } catch {
      signal.throwIfAborted();
      // Hidden, covered or removed controls are skipped.
    }
  }

  let raw: RawLinks | null = null;
  try {
    raw = await sweep(page, signal, progress);
    progress(`Picturing what moves on ${path}`);
    await picture(
      page,
      [
        ...raw.elements.map(({ element }) => element),
        ...phases.flatMap(({ capture, release }) => [
          ...Object.values(capture.elements),
          ...Object.values(release?.elements ?? {}),
        ]),
      ],
      signal,
    );
  } catch (error) {
    // The page may have moved on by itself. What was recorded still counts.
    signal.throwIfAborted();
    if (page.isClosed()) throw error;
  }
  const links = raw ? buildLinks(path, raw) : [];
  let stage: SceneStage | null = null;
  try {
    const scene = await recordStage(page, signal, progress);
    stage =
      scene &&
      buildStage(path, scene.raw, scene.replay, scene.uniforms, scene.seen);
  } catch (error) {
    // A scene that cannot be read does not cost the rest of the report.
    signal.throwIfAborted();
    if (page.isClosed()) throw error;
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return { phases, libraries, links, stage };
}

/**
 * Reads how a public website moves and returns it as data that can be played
 * back. Only GET requests leave the page, so clicking changes nothing remotely.
 */
export async function captureMotion({
  url,
  maxPages = 1,
  progress = () => {},
  signal,
  resolve,
}: MotionOptions): Promise<MotionReport> {
  const requested = normalizeUrl(url);
  const limit = Math.min(Math.max(1, maxPages), maxMotionPages);
  const deadline = AbortSignal.timeout(8 * 60_000);
  const cancellation = signal ? AbortSignal.any([deadline, signal]) : deadline;

  return withPublicSite(
    async (context) => {
      await context.addInitScript(installStage);
      await context.addInitScript(installRecorder);
      const page = await context.newPage();
      page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
      progress("Opening the website");
      const status = await open(page, requested.href, cancellation);
      if (status < 200 || status >= 300)
        throw new DomainError(
          "PAGE_REFUSED",
          `The website answered with status ${status || "unknown"}, so there was nothing to read.`,
        );
      const origin = new URL(page.url());
      const title = await page.title();
      const hrefs = limit > 1 ? await pageLinks(page) : [];

      const first = await recordPage(
        page,
        origin.pathname,
        cancellation,
        progress,
      );
      const { phases, links } = first;
      let stage = first.stage;
      const libraries = new Set(first.libraries);
      let failed = 0;

      if (limit > 1) {
        const { robots } = await discover(context, origin, cancellation, 0);
        const found = hrefs.flatMap((href) => {
          const next = sitePage(href, origin);
          return next &&
            next.pathname !== origin.pathname &&
            allowedByRobots(next, robots)
            ? [next]
            : [];
        });
        const start = sitePage(origin.href, origin) ?? origin;
        for (const next of choosePages(start, found, limit).slice(1)) {
          try {
            const answered = await open(page, next.href);
            if (answered < 200 || answered >= 300) {
              failed++;
              continue;
            }
            const recorded = await recordPage(
              page,
              next.pathname,
              cancellation,
              progress,
            );
            phases.push(...recorded.phases);
            links.push(...recorded.links);
            // One scene per site. The first with a replay says the most.
            if (!stage?.replay) stage = recorded.stage ?? stage;
            recorded.libraries.forEach((name) => libraries.add(name));
          } catch {
            cancellation.throwIfAborted();
            failed++;
          }
        }
      }

      progress("Rebuilding the animations");
      return buildMotion({
        sourceUrl: origin.href,
        title,
        libraries: [...libraries],
        phases,
        links: links
          .slice(0, 80)
          .map((link, i) => ({ ...link, id: `sn-l${i + 1}` })),
        stage: stage ?? undefined,
        notes: [
          "Recorded at a 1440 by 900 window. Mobile-only menus and gestures are not included.",
          "Links and forms were not clicked, and only GET requests left the page.",
          failed ? `${failed} pages could not be read.` : "",
        ],
      });
    },
    cancellation,
    resolve,
  );
}
