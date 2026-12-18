/** Turns raw page records into a clean, bounded and safe report. */
import type { RawCapture, RawElement, RawRecord } from "./collect.js";
import { motionReportSchema } from "./model.js";
import type { Keyframe, MotionReport, Style, Track, Trigger } from "./model.js";
import { simplify } from "./timeline.js";

export interface Phase {
  page: string;
  trigger: Trigger;
  control: string | null;
  capture: RawCapture;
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
const cleanText = (value: string, max: number) =>
  value
    .replace(/[\u0000-\u001f\u007f<`|*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const cleanStyle = (style: Style) =>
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
  const all = record.keyframes.map(({ offset, easing, style }) => ({
    offset: round(offset),
    ...(easing && easing !== "linear" ? { easing: cleanCss(easing) } : {}),
    style: cleanStyle(style),
  }));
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
        changed.map((name) => [name, frame.style[name]!]),
      ),
    })),
  );
}

/** A transition is recorded once per property. Put them back together. */
function merge(records: RawRecord[]): RawRecord[] {
  const merged = new Map<string, RawRecord>();
  return records.flatMap((record) => {
    if (record.source !== "css-transition") return [record];
    const key = `${record.element}|${record.duration}|${record.delay}|${record.keyframes[0]?.easing}`;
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

const appearance = (element: RawElement) => ({
  tag: cleanText(element.tag, 20),
  text: cleanText(element.text, 40),
  width: element.width,
  height: element.height,
  style: cleanStyle(element.style),
});

export function buildMotion(input: {
  sourceUrl: string;
  title: string;
  libraries: string[];
  phases: Phase[];
  notes: string[];
}): MotionReport {
  const tracks = new Map<string, Track>();
  const counts = new Map<Trigger, number>();
  let scrollLinked = 0;
  let dropped = 0;
  for (const { page, trigger, control, capture } of input.phases) {
    scrollLinked += capture.scrollLinked;
    for (const record of merge(capture.records)) {
      const element = capture.elements[record.element];
      if (!element) continue;
      const keyframes = frames(record).filter(
        (frame) => Object.keys(frame.style).length,
      );
      if (!keyframes.length) continue;
      const timing = {
        duration: Math.round(Math.min(record.duration, 600_000)),
        delay: Math.round(record.delay),
        iterations: record.iterations,
        direction:
          directions.find((value) => value === record.direction) ?? "normal",
        easing: cleanCss(record.easing) || "linear",
      };
      const key = JSON.stringify([trigger, timing, keyframes]);
      const same = tracks.get(key);
      if (same) {
        same.uses++;
        continue;
      }
      const count = counts.get(trigger) ?? 0;
      if (count >= perTrigger || tracks.size >= maxTracks) {
        dropped++;
        continue;
      }
      counts.set(trigger, count + 1);
      tracks.set(key, {
        id: `sn-${tracks.size + 1}`,
        page: cleanText(page, 200),
        trigger,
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
  }
  return motionReportSchema.parse({
    schemaVersion: "1",
    sourceUrl: input.sourceUrl,
    title: cleanText(input.title, 150),
    capturedAt: new Date().toISOString(),
    libraries: input.libraries,
    tracks: [...tracks.values()],
    notes: [
      ...input.notes,
      scrollLinked
        ? `${scrollLinked} scroll-linked animations follow the scroll position and were not rebuilt.`
        : "",
      input.libraries.includes("canvas or WebGL drawing")
        ? "Motion drawn inside canvas or WebGL cannot be read."
        : "",
      input.libraries.includes("Lottie")
        ? "Lottie artwork is not extracted."
        : "",
      dropped ? `${dropped} further animations were left out.` : "",
    ].filter(Boolean),
  });
}
