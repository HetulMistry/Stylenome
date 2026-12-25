import type { playStage } from "./stage-player.js";
import type { StageFrame, StageRecording, TakeKind } from "./stage.js";
import type { SceneStage } from "./model.js";

type Interaction = NonNullable<SceneStage["interactions"]>[number];
export interface FramePair {
  input: TakeKind;
  before: StageFrame;
  after: StageFrame;
  /** Mean difference per color channel, from 0 to 255. */
  change: number;
}

const difference = (a: number[], b: number[]) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) /
  Math.max(1, a.length);

/** For each input, its first frame and the one that differs from it the most. */
export function pairFrames(frames: StageFrame[]): FramePair[] {
  return (["time", "scroll", "pointer", "drag"] as const).flatMap((input) => {
    const [before, ...rest] = frames.filter(({ kind }) => kind === input);
    if (!before || !rest.length) return [];
    const [after, change] = rest
      .map((frame) => [frame, difference(before.pixels, frame.pixels)] as const)
      .reduce((most, next) => (next[1] > most[1] ? next : most));
    return [{ input, before, after, change }];
  });
}

/**
 * Says for each input whether the scene answered it and whether the replay shows
 * the same. `distances` holds how far the replayed "after" frames are from the
 * recorded ones, in the order of the pairs, or null when nothing could be replayed.
 */
export function judgeReplay(
  pairs: FramePair[],
  linked: TakeKind[],
  distances: number[] | null,
): Interaction[] {
  const idle = pairs.find(({ input }) => input === "time")?.change ?? 0;
  return pairs.map(({ input, before, after, change }, i) => {
    const reacts =
      input === "time"
        ? change > 0.5
        : linked.includes(input) || change > Math.max(1, idle * 3);
    const away = distances?.[i];
    const status = !reacts
      ? "still"
      : away === undefined
        ? "unsure"
        : away <= Math.max(2, change * 0.25)
          ? "replays"
          : // The scene also moves by itself, so the two moments may differ.
            input !== "time" && idle > 1
            ? "unsure"
            : "differs";
    return { input, status, before: before.image, after: after.image };
  });
}

/**
 * Draws the recorded moments with the replay player and returns how far each is
 * from the original. Sent to a blank page, so it must stay self-contained.
 */
export async function checkReplay(
  play: typeof playStage,
  packed: string,
  shots: Pick<StageFrame, "kind" | "at" | "seconds" | "pixels">[],
  idle: number[],
  [width, height]: [number, number],
) {
  const bytes = Uint8Array.from(atob(packed), (char) => char.charCodeAt(0));
  const recording = (await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json()) as StageRecording;
  const canvas = document.createElement("canvas");
  const stage = await play(canvas, recording);
  const pen = new OffscreenCanvas(width, height).getContext("2d", {
    willReadFrequently: true,
  })!;
  return shots.map(({ kind, at, seconds, pixels }) => {
    let best = Infinity;
    // An input is replayed at any moment of the idle loop, so all are tried.
    for (const moment of kind === "time" ? [seconds] : [seconds, ...idle]) {
      const x = kind === "pointer" ? at[0] : kind === "drag" ? at[0] * 0.48 : 0;
      stage.draw(
        moment,
        kind === "scroll" ? at[0] : 0,
        x,
        kind === "pointer" ? at[1] : 0,
        kind === "drag" ? at[0] : 0,
      );
      pen.fillStyle = recording.background || "#fff";
      pen.fillRect(0, 0, width, height);
      pen.drawImage(canvas, 0, 0, width, height);
      const { data } = pen.getImageData(0, 0, width, height);
      let sum = 0;
      for (let i = 0; i < data.length / 4; i++)
        for (const channel of [0, 1, 2])
          sum += Math.abs(data[i * 4 + channel]! - pixels[i * 3 + channel]!);
      best = Math.min(best, sum / pixels.length);
    }
    return best;
  });
}
