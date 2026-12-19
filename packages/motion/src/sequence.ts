import type { MotionReport } from "./model.js";

/** Serialized into motion.js. Keep this function self-contained and DOM-only. */
export function createSequence(
  report: MotionReport,
  index: number,
  targets: Element[],
  exit = false,
) {
  if (report.schemaVersion !== "2")
    throw new Error("Sequences require a version 2 motion report");
  const scene = report.scenes[index];
  if (!scene) throw new Error("Unknown motion sequence");
  const tracks = new Map(report.tracks.map((track) => [track.id, track]));
  const effects: { animation: Animation; start: number; hold: boolean }[] = [];
  const seen = new Map<number, Set<string>>();
  const lanes: { target: number; start: number; end: number; track: string }[] =
    [];
  let duration = 1;
  let skipped = 0;
  const cues = exit ? scene.exit : scene.enter;
  // Later phases on the same element must not mask earlier keyframes while waiting.
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    const track = tracks.get(cue.track);
    const element = targets[cue.target];
    if (!track || !element) {
      skipped++;
      continue;
    }
    const start = cue.start + track.delay;
    const end = start + track.duration * (track.iterations ?? 1);
    const frames = track.keyframes.map((frame) => {
      const values: Keyframe = {
        offset: frame.offset,
        easing: frame.easing || "linear",
      };
      for (const [name, value] of Object.entries(frame.style)) {
        const property = name.startsWith("--")
          ? name
          : name.replace(/-([a-z])/g, (_, letter: string) =>
              letter.toUpperCase(),
            );
        if (
          ![
            "offset",
            "easing",
            "composite",
            "constructor",
            "prototype",
          ].includes(property)
        )
          values[property] = value;
      }
      return values;
    });
    try {
      const animation = element.animate(frames, {
        id: "sequence-" + cue.track,
        duration: track.duration,
        delay: track.delay,
        easing: track.easing,
        direction: track.direction,
        iterations: track.iterations ?? Infinity,
        composite: cue.composite,
        // Transitions and sampled styles persist until the next state change.
        fill:
          track.source === "css-animation" || track.source === "web-animation"
            ? cue.fill
            : "both",
      });
      animation.pause();
      // Keep staggered targets in their first pose until their own start.
      // A subsequent effect on the same property must leave the earlier one visible.
      const properties = seen.get(cue.target) ?? new Set<string>();
      const keys = track.keyframes.flatMap((frame) => Object.keys(frame.style));
      const hold =
        !keys.some((key) => properties.has(key)) &&
        (track.source === "css-transition" ||
          track.source === "script" ||
          cue.fill === "both" ||
          cue.fill === "backwards");
      for (const key of keys) properties.add(key);
      seen.set(cue.target, properties);
      effects.push({ animation, start: cue.start, hold });
      lanes.push({
        target: cue.target,
        start: Math.max(0, start),
        end,
        track: cue.track,
      });
      duration = Math.max(duration, end);
    } catch {
      skipped++;
    }
  }
  let time = 0;
  let frame: number | undefined;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function pause() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }
  function seek(ms: number) {
    time = Math.max(0, Math.min(ms, duration));
    for (const effect of effects) {
      const local = time - effect.start;
      if (local < 0 && !effect.hold) {
        // An idle animation has no effect, including backward fill.
        effect.animation.cancel();
      } else {
        effect.animation.currentTime = Math.max(0, local);
        effect.animation.pause();
      }
    }
  }
  function play(
    reverse = false,
    update?: (time: number, done: boolean) => void,
    speed = () => 1,
  ) {
    pause();
    if (reverse ? time <= 0 : time >= duration) seek(reverse ? duration : 0);
    let previous = performance.now();
    function advance(now: number) {
      const delta = Math.max(0, now - previous) * speed();
      previous = now;
      seek(
        reduced.matches
          ? reverse
            ? 0
            : duration
          : time + (reverse ? -delta : delta),
      );
      const done = reverse ? time === 0 : time === duration;
      frame = done ? undefined : requestAnimationFrame(advance);
      update?.(time, done);
    }
    advance(previous);
  }
  function dispose() {
    pause();
    for (const effect of effects) effect.animation.cancel();
  }
  seek(0);
  return {
    duration,
    lanes,
    skipped,
    seek,
    pause,
    play,
    dispose,
    get time() {
      return time;
    },
  };
}
