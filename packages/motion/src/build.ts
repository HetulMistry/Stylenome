import type { RawCapture, RawElement, RawRecord } from "./collect.js";
import { motionReportSchema } from "./model.js";
import type {
  Keyframe,
  Link,
  MotionReport,
  Scene,
  SceneStage,
  Style,
  Track,
  Trigger,
} from "./model.js";
import { simplify } from "./timeline.js";

export interface Phase {
  page: string;
  trigger: Trigger;
  control: string | null;
  capture: RawCapture;
  release?: RawCapture;
}

const maxTracks = 120;
const perTrigger = 40;

/**
 * Captured values end up in stylesheets we write, so anything that could close
 * a rule or fetch from elsewhere is removed.
 */
export function cleanCss(value: string, max = 300) {
  const safe = value
    .slice(0, max)
    .replace(/\/\*|\*\/|[{}<>;@\\\u0000-\u001f\u007f]/g, " ")
    .replace(/(url|image-set|image|src|cross-fade)\s*\([^)]*\)?/gi, "none")
    .trim();
  const balanced =
    safe.split('"').length % 2 === 1 &&
    safe.split("'").length % 2 === 1 &&
    safe.split("(").length === safe.split(")").length;
  return balanced ? safe : "";
}
export const cleanText = (value: string, max: number) =>
  value
    .replace(/[\u0000-\u001f\u007f<`|*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
export const cleanStyle = (style: Style) =>
  Object.fromEntries(
    Object.entries(style).flatMap(([name, value]) => {
      if (!/^[a-z-]{2,40}$/.test(name)) return [];
      const safe = cleanCss(value);
      return safe ? [[name, safe]] : [];
    }),
  );
const round = (value: number) =>
  Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
const directions = [
  "normal",
  "reverse",
  "alternate",
  "alternate-reverse",
] as const;

function frames(record: RawRecord): Keyframe[] {
  const all = record.keyframes
    .map(({ offset, easing, style }) => ({
      offset: round(offset),
      ...(easing && easing !== "linear" ? { easing: cleanCss(easing) } : {}),
      style: cleanStyle(style) as Style,
    }))
    // An element that the script removed has no style from then on.
    .filter(({ style }) => Object.keys(style).length);
  if (record.source !== "script") return all;
  // Keep only the properties the script actually changed.
  const changed = Object.keys(all[0]?.style ?? {}).filter((name) =>
    all.some((frame) => frame.style[name] !== all[0]!.style[name]),
  );
  if (!changed.length) return [];
  return simplify(
    all.map((frame) => ({
      ...frame,
      style: Object.fromEntries(
        changed.flatMap((name) =>
          frame.style[name] === undefined ? [] : [[name, frame.style[name]]],
        ),
      ),
    })),
  );
}

/** A transition is recorded once per property. Put them back together. */
function merge(records: RawRecord[]): RawRecord[] {
  const merged = new Map<string, RawRecord>();
  return records.flatMap((record) => {
    if (record.source !== "css-transition") return [record];
    const key = JSON.stringify([
      record.element,
      record.start,
      record.duration,
      record.delay,
      record.easing,
      record.keyframes.map((frame) => [frame.offset, frame.easing]),
    ]);
    const first = merged.get(key);
    if (!first) {
      const copy = structuredClone(record);
      merged.set(key, copy);
      return [copy];
    }
    first.keyframes.forEach((frame, index) =>
      Object.assign(frame.style, record.keyframes[index]?.style),
    );
    return [];
  });
}

export const appearance = (element: RawElement) => ({
  tag: cleanText(element.tag, 20),
  text: cleanText(element.text, 40),
  width: element.width,
  height: element.height,
  style: cleanStyle(element.style),
  ...(element.image ? { image: element.image } : {}),
});

export function buildMotion(input: {
  sourceUrl: string;
  title: string;
  libraries: string[];
  phases: Phase[];
  links?: Link[];
  stage?: SceneStage | undefined;
  notes: string[];
}): MotionReport {
  const tracks = new Map<string, Track>();
  const counts = new Map<Trigger, number>();
  let scrollLinked = 0;
  let dropped = 0;
  const scenes: Scene[] = [];
  let remaining = 480;
  // The frame sampler also saw these move, as if they had played by themselves.
  const followers = new Set(
    (input.links ?? []).map(({ page, selector }) => `${page} ${selector}`),
  );
  for (const { page, trigger, control, capture, release } of input.phases) {
    scrollLinked += capture.scrollLinked;
    const linkedRecords = capture.records.filter((record) => record.linked);
    for (const linked of linkedRecords.length ? [false, true] : [false]) {
      const action = linked ? "scroll" : trigger;
      const scene: Scene = {
        page: cleanText(page, 200),
        trigger: action,
        control: control === null ? null : cleanText(control, 40),
        linked,
        enter: [],
        exit: [],
        targets: [],
      };
      const ids = new Map<number, number>();
      function collect(batch: RawCapture, side: "enter" | "exit") {
        const records = merge(
          batch.records.filter((record) => Boolean(record.linked) === linked),
        );
        const origin =
          trigger === "load" && records.length
            ? Math.min(...records.map((r) => r.start ?? 0))
            : 0;
        for (const record of records) {
          if (!remaining || scene[side].length >= 80) {
            dropped++;
            continue;
          }
          const element = batch.elements[record.element];
          if (!element) continue;
          if (
            record.source === "script" &&
            followers.has(
              `${cleanText(page, 200)} ${cleanText(element.selector, 200)}`,
            )
          )
            continue;
          const keyframes = frames(record);
          if (!keyframes.length) continue;
          const timing = {
            duration: Math.round(Math.min(record.duration, 600_000)),
            delay: Math.round(record.delay),
            iterations: record.iterations,
            direction:
              directions.find((value) => value === record.direction) ??
              "normal",
            easing: cleanCss(record.easing) || "linear",
          };
          const key = JSON.stringify([action, timing, keyframes]);
          const same = tracks.get(key);
          if (same) {
            same.uses++;
          } else {
            const count = counts.get(action) ?? 0;
            if (count >= perTrigger || tracks.size >= maxTracks) {
              dropped++;
              continue;
            }
            counts.set(action, count + 1);
            tracks.set(key, {
              id: `sn-${tracks.size + 1}`,
              page: cleanText(page, 200),
              trigger: action,
              source: record.source,
              name: record.name ? cleanText(record.name, 60) || null : null,
              control: control === null ? null : cleanText(control, 40),
              selector: cleanText(element.selector, 200),
              ...timing,
              keyframes,
              element: appearance(element),
              uses: 1,
            });
          }
          let target = ids.get(record.element);
          if (target === undefined) {
            target = scene.targets.length;
            ids.set(record.element, target);
            scene.targets.push({
              ...appearance(element),
              parent: null,
              selector: cleanText(element.selector, 200),
              x: element.x ?? 0,
              y: element.y ?? target * 80,
            });
          }
          scene[side].push({
            track: tracks.get(key)!.id,
            target,
            start: Math.max(0, Math.round((record.start ?? 0) - origin)),
            composite: record.composite ?? "replace",
            fill: record.fill ?? "both",
          });
          remaining--;
        }
      }
      collect(capture, "enter");
      if (release && !linked && scene.enter.length) collect(release, "exit");
      for (const [id, index] of ids) {
        const source = capture.elements[id] ?? release?.elements[id];
        const parent = source?.ancestors?.find(
          (ancestor) => ancestor !== id && ids.has(ancestor),
        );
        if (parent !== undefined)
          scene.targets[index]!.parent = ids.get(parent)!;
      }
      if (scene.enter.length) scenes.push(scene);
    }
  }
  return motionReportSchema.parse({
    schemaVersion: "2",
    scenes,
    ...(input.links?.length ? { links: input.links } : {}),
    ...(input.stage ? { stage: input.stage } : {}),
    sourceUrl: input.sourceUrl,
    title: cleanText(input.title, 150),
    capturedAt: new Date().toISOString(),
    libraries: input.libraries,
    tracks: [...tracks.values()],
    notes: [
      ...input.notes,
      scrollLinked
        ? `${scrollLinked} scroll-linked effects detected. Their progress is normalized to one second for scrubbing. Original scroll ranges are not preserved.`
        : "",
      input.stage && !input.stage.replay
        ? !input.stage.draws &&
          input.stage.canvases.some(({ kind }) => kind === "webgl2")
          ? "The 3D scene had not drawn anything after a minute, so it was not recorded. The website may have been slow to load. Scan it again."
          : "The 3D scene could be described but not replayed. It was too large, or it is drawn without WebGL 2."
        : "",
      !input.stage && input.libraries.includes("canvas or WebGL drawing")
        ? "The page has a canvas, but no WebGL scene was found. Motion in 2D canvases is not recorded."
        : "",
      input.libraries.includes("Lottie")
        ? "Lottie artwork is not extracted."
        : "",
      dropped ? `${dropped} further animations were left out.` : "",
    ].filter(Boolean),
  });
}
