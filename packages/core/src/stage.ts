/** Drives a page's 3D scene the way a visitor would, and records what it draws. */
import { gzipSync } from "node:zlib";
import {
  checkReplay,
  frameSample,
  judgeReplay,
  linkUniforms,
  pairFrames,
  playStage,
} from "@stylenome/motion";
import type {
  FramePair,
  RawStage,
  SceneStage,
  TakeKind,
} from "@stylenome/motion";
import type { Page } from "./visit.js";

const budget = 70_000;
/** Still a desktop layout, with half the pixels to draw without a GPU. */
const window3d = { width: 1024, height: 640 };
/** What a replay may weigh inside scene.html, compressed. */
const maxReplay = 15_000_000;

export interface StageCapture {
  raw: RawStage;
  /** Uniform names by the input they follow. */
  uniforms: Record<string, string[]>;
  /** The recording as compressed JSON in base64. Null when it was too large. */
  replay: string | null;
  /** The page around the scene, and the frames of every input that was tried. */
  seen: Pick<SceneStage, "preview" | "interactions">;
}

/** The first screen of the page. Null when the browser cannot picture it in time. */
async function photograph(page: Page) {
  const shot = await page
    .screenshot({ type: "jpeg", quality: 70, timeout: 10_000 })
    .catch(() => null);
  return shot && shot.length < 1_000_000
    ? { preview: `data:image/jpeg;base64,${shot.toString("base64")}` }
    : {};
}

/** Plays the recording in a blank page and measures how far it is from the original. */
async function compare(page: Page, replay: string, pairs: FramePair[]) {
  const blank = await page.context().newPage();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const idle = pairs.flatMap(({ input, before, after }) =>
      input === "time" ? [before.seconds, after.seconds] : [],
    );
    const shots = pairs.map(({ after: { kind, at, seconds, pixels } }) => ({
      kind,
      at,
      seconds,
      pixels,
    }));
    const steps = idle.length
      ? Array.from(
          { length: 9 },
          (_, i) =>
            Math.min(...idle) +
            (i / 8) * (Math.max(...idle) - Math.min(...idle)),
        )
      : [0];
    return await Promise.race([
      blank.evaluate<number[]>(
        `(${checkReplay.toString()})(${playStage.toString()}, ${JSON.stringify(replay)}, ${JSON.stringify(shots)}, ${JSON.stringify(steps)}, ${JSON.stringify(frameSample)})`,
      ),
      new Promise<null>((done) => {
        timer = setTimeout(() => done(null), 20_000);
      }),
    ]);
  } catch {
    // Without a comparison the report says so. The recording still counts.
    return null;
  } finally {
    clearTimeout(timer);
    await blank.close();
  }
}

export async function recordStage(
  page: Page,
  signal: AbortSignal,
  progress: (step: string) => void,
): Promise<StageCapture | null> {
  const call = <T>(
    name: "ready" | "begin" | "frames" | "take" | "finish",
    ...args: unknown[]
  ) =>
    page.evaluate(
      ([method, given]) =>
        (
          Reflect.get(window, "__snStage") as unknown as
            Record<string, (...args: unknown[]) => unknown> | undefined
        )?.[method]?.(...given),
      [name, args] as const,
    ) as Promise<T>;
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  // Without a scene the window is left alone.
  if (!(await call<number | undefined>("begin"))) {
    const raw = await call<RawStage | undefined>("finish");
    return raw?.canvases.length || raw?.refused
      ? { raw, uniforms: {}, replay: null, seen: await photograph(page) }
      : null;
  }
  progress("Waiting for the 3D scene to load");
  await call("ready");
  await page.setViewportSize(window3d);
  await page.waitForTimeout(600);
  await call("begin");
  // Some scenes lower their own resolution when frames are slow. The recording
  // needs one size from start to end. Six seconds of scene time also let most
  // intro animations finish.
  const sizes = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelectorAll("canvas"),
        ({ width, height }) => `${width}x${height}`,
      ).join(),
    );
  for (let attempt = 0; attempt < 7; attempt++) {
    signal.throwIfAborted();
    const before = await sizes();
    await call("frames", 45, 8000);
    if (attempt >= 3 && (await sizes()) === before) break;
  }
  await call("begin");
  let preview: Pick<SceneStage, "preview"> = {};
  const end = Date.now() + budget;
  const view = window3d;
  const move = (x: number, y: number) =>
    page.mouse.move(
      ((x + 1) / 2) * (view.width - 2) + 1,
      ((y + 1) / 2) * (view.height - 2) + 1,
    );
  try {
    progress("Reading the 3D scene");
    await move(0, 0);
    const pace = await call<number>("frames", 10);
    preview = await photograph(page);
    // Eased movement needs time to arrive. Slow scenes get fewer frames of it.
    const settle = Math.max(6, Math.min(24, Math.round(900 / pace)));
    const take = async (kind: TakeKind, x: number, y = 0) => {
      signal.throwIfAborted();
      return Date.now() < end && (await call<boolean>("take", kind, [x, y]));
    };
    const began = Date.now();
    for (let i = 0; i < 14; i++) {
      if (!(await take("time", (i * 4) / 30))) break;
      await call("frames", 2);
    }
    const cost = (Date.now() - began) / 14 + settle * pace;

    const scrollable = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    const native = scrollable > view.height * 0.3;
    // Slow scenes get fewer stops, so there is time left for the pointer.
    const stops = 1 + 2 * Math.max(2, Math.min(6, Math.floor(10_000 / cost)));
    // The last two return to the middle and the top.
    const visits = [...Array(stops).keys(), (stops - 1) / 2, 0];
    for (const [i, stop] of visits.entries()) {
      progress(`Scrolling through the 3D scene (${i + 1} of ${visits.length})`);
      const at = stop / (stops - 1);
      if (native)
        await page.evaluate(
          (top) => window.scrollTo({ top, behavior: "instant" }),
          scrollable * at,
        );
      // Pages with their own scrolling only answer to the wheel.
      else
        await page.mouse.wheel(
          0,
          view.height * 0.6 * (stop - (visits[i - 1] ?? 0)),
        );
      await call("frames", i < stops ? settle : settle * 2);
      if (!(await take("scroll", at))) break;
    }

    progress("Moving the pointer over the 3D scene");
    for (const [x, y] of [
      [0, 0],
      [-0.8, 0],
      [0.8, 0],
      [0, -0.8],
      [0, 0.8],
      [0, 0],
    ] as const) {
      await move(x, y);
      await call("frames", settle);
      if (!(await take("pointer", x, y))) break;
    }

    // Orbit controls and draggable models. A page control is never dragged.
    const free = await page.evaluate(
      () =>
        document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
          ?.localName === "canvas",
    );
    if (free) {
      await page.mouse.down();
      for (let i = 0; i <= 4; i++) {
        await move(i * 0.12, 0);
        await call("frames", Math.ceil(settle / 2));
        if (!(await take("drag", i / 4))) break;
      }
      await page.mouse.up();
    }
  } catch (error) {
    signal.throwIfAborted();
    // The page may have navigated away. Without its recorder nothing is left.
    if (page.isClosed()) throw error;
  }
  const raw = await call<RawStage | undefined>("finish");
  if (!raw) return null;
  const { recording } = raw;
  const uniforms = recording ? linkUniforms(recording) : {};
  const replay = recording?.takes.length
    ? gzipSync(JSON.stringify(recording)).toString("base64")
    : null;
  const kept = replay && replay.length <= maxReplay ? replay : null;
  const pairs = pairFrames(raw.frames ?? []);
  progress("Comparing the replay with the 3D scene");
  return {
    raw,
    uniforms,
    replay: kept,
    seen: {
      ...preview,
      ...(pairs.length
        ? {
            interactions: judgeReplay(
              pairs,
              Object.keys(uniforms) as TakeKind[],
              kept ? await compare(page, kept, pairs) : null,
            ),
          }
        : {}),
    },
  };
}
