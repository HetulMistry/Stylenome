/**
 * Animations as plain values: a duration and a function from time to a frame.
 * The idea and the combinator names follow Reanimate
 * (https://github.com/reanimate/reanimate, Unlicense), rewritten in TypeScript
 * for CSS style frames instead of SVG.
 */
import type { Keyframe, Style, Track } from "./model.js";

export interface Animation<T> {
  /** Milliseconds. */
  duration: number;
  frame(time: number): T;
}

/** Maps linear progress to eased progress, both from 0 to 1. */
export type Signal = (progress: number) => number;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function animate<T>(
  duration: number,
  draw: (progress: number) => T,
): Animation<T> {
  return {
    duration,
    frame: (time) => draw(duration ? clamp(time / duration) : 1),
  };
}

/** Holds the first frame before starting. */
export function delay<T>(ms: number, animation: Animation<T>): Animation<T> {
  return {
    duration: Math.max(0, animation.duration + ms),
    frame: (time) => animation.frame(Math.max(0, time - ms)),
  };
}

/** One after another. */
export function seq<T>(
  first: Animation<T>,
  ...rest: Animation<T>[]
): Animation<T> {
  const all = [first, ...rest];
  return {
    duration: all.reduce((total, { duration }) => total + duration, 0),
    frame(time) {
      let left = time;
      for (const animation of all.slice(0, -1)) {
        if (left < animation.duration) return animation.frame(left);
        left -= animation.duration;
      }
      return all.at(-1)!.frame(left);
    },
  };
}

/** All together. Shorter ones hold their last frame. */
export function par<T>(animations: Animation<T>[]): Animation<T[]> {
  return {
    duration: Math.max(0, ...animations.map(({ duration }) => duration)),
    frame: (time) =>
      animations.map((animation) =>
        animation.frame(Math.min(time, animation.duration)),
      ),
  };
}

export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Signal {
  const at = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  return (progress) => {
    if (progress <= 0 || progress >= 1) return clamp(progress);
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step++) {
      const middle = (low + high) / 2;
      if (at(x1, x2, middle) < progress) low = middle;
      else high = middle;
    }
    return at(y1, y2, low);
  };
}

const named: Record<string, [number, number, number, number]> = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

export function parseEasing(easing = "linear"): Signal {
  const curve =
    named[easing] ??
    /^cubic-bezier\(([^)]+)\)$/.exec(easing)?.[1]?.split(",").map(Number);
  if (curve?.length === 4 && curve.every(Number.isFinite))
    return cubicBezier(...(curve as [number, number, number, number]));
  const steps = /^steps\((\d+)/.exec(easing)?.[1];
  if (steps)
    return (progress) =>
      Math.floor(clamp(progress) * Number(steps)) / Number(steps);
  return clamp;
}

const numbers = /-?(?:\d*\.)?\d+(?:e-?\d+)?/gi;
const skeleton = (value: string) => value.replace(numbers, "#");

/** Blends two CSS values whose numbers line up. Anything else switches over. */
export function mixValue(from: string, to: string, progress: number) {
  if (skeleton(from) !== skeleton(to)) return progress < 0.5 ? from : to;
  const ends = to.match(numbers) ?? [];
  let index = 0;
  return from.replace(numbers, (start) => {
    const end = Number(ends[index++]);
    const value = Number(start) + (end - Number(start)) * progress;
    return String(Math.round(value * 1000) / 1000);
  });
}

export function mixStyle(from: Style, to: Style, progress: number): Style {
  return Object.fromEntries(
    Object.keys({ ...from, ...to }).map((name) => [
      name,
      mixValue(from[name] ?? to[name]!, to[name] ?? from[name]!, progress),
    ]),
  );
}

export function sampleKeyframes(frames: Keyframe[], progress: number): Style {
  const next = frames.findIndex((frame) => frame.offset >= progress);
  if (next === 0) return frames[0]!.style;
  if (next < 0) return frames.at(-1)!.style;
  const from = frames[next - 1]!;
  const to = frames[next]!;
  const local = (progress - from.offset) / (to.offset - from.offset || 1);
  return mixStyle(from.style, to.style, parseEasing(from.easing)(local));
}

/** One pass of a captured track, including its delay. */
export function trackAnimation(track: Track): Animation<Style> {
  const signal = parseEasing(track.easing);
  return delay(
    track.delay,
    animate(track.duration, (progress) =>
      sampleKeyframes(track.keyframes, signal(progress)),
    ),
  );
}

/** Drops sampled frames that the neighbouring frames already describe. */
export function simplify(frames: Keyframe[]): Keyframe[] {
  const close = (a: string, b: string) => {
    if (a === b) return true;
    if (skeleton(a) !== skeleton(b)) return false;
    const right = b.match(numbers) ?? [];
    return (a.match(numbers) ?? []).every(
      (value, index) =>
        Math.abs(Number(value) - Number(right[index])) <=
        Math.max(0.02, Math.abs(Number(value)) * 0.02),
    );
  };
  const covers = (from: number, to: number) => {
    const start = frames[from]!;
    const end = frames[to]!;
    return frames.slice(from + 1, to).every((frame) => {
      const guess = mixStyle(
        start.style,
        end.style,
        (frame.offset - start.offset) / (end.offset - start.offset || 1),
      );
      return Object.entries(frame.style).every(([name, value]) =>
        close(value, guess[name] ?? ""),
      );
    });
  };
  if (frames.length < 3) return frames;
  const kept = [frames[0]!];
  let last = 0;
  for (let index = 2; index < frames.length; index++)
    if (!covers(last, index)) {
      last = index - 1;
      kept.push(frames[last]!);
    }
  kept.push(frames.at(-1)!);
  return kept;
}
