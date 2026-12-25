import { cleanText } from "./build.js";
import { followedParts, follows } from "./follow.js";
import { stageSchema } from "./model.js";
import type { SceneStage } from "./model.js";
import type { RawStage, StageRecording, TakeKind } from "./stage.js";

const inputs = ["scroll", "pointer", "drag"] as const;
const place = (at: [number, number]) => at.join();

/** Notes on every uniform which input it follows, for the player and the report. */
export function linkUniforms(recording: StageRecording) {
  const of = (kind: TakeKind) =>
    recording.takes.filter((take) => take.kind === kind);
  const drawn = new Map(
    recording.takes.map((take) => [
      take,
      new Map(take.ops.map(([id, change]) => [id, change?.uniforms ?? {}])),
    ]),
  );
  const names: Record<string, string[]> = {};
  recording.answers = {};
  recording.ops.forEach((op, id) => {
    const changing = new Set(
      recording.takes.flatMap((take) =>
        Object.keys(drawn.get(take)!.get(id) ?? {}),
      ),
    );
    for (const name of changing) {
      if (name.startsWith("words ")) continue;
      const read = (kind: TakeKind) =>
        of(kind).flatMap((take) => {
          const change = drawn.get(take)!.get(id);
          const value = change && (change[name] ?? op.uniforms?.[name]);
          return value ? [{ at: place(take.at), value }] : [];
        });
      const idle = read("time").map(({ value }) => value);
      const parts = Object.fromEntries(
        inputs.map((kind) => [kind, followedParts(read(kind), idle)]),
      ) as Record<(typeof inputs)[number], number[]>;
      // Dragging also moves the pointer.
      parts.drag = parts.drag.filter((i) => !parts.pointer.includes(i));
      for (const kind of inputs) {
        if (!parts[kind].length) continue;
        ((recording.answers![id] ??= {})[name] ??= {})[kind] = parts[kind];
        names[kind] = [...new Set([...(names[kind] ?? []), name])];
      }
    }
  });
  return names;
}

/** Page-written text ends up in Markdown and HTML, so all of it is cleaned. */
export function buildStage(
  page: string,
  { recording, scene, ...raw }: RawStage,
  replay: string | null,
  uniforms: Record<string, string[]>,
  seen: Pick<SceneStage, "preview" | "interactions"> = {},
): SceneStage {
  const text = (value: string) => cleanText(value, 160);
  const moves = (matrices: (number[] | null)[]) => {
    const read = (kind: TakeKind) =>
      (scene?.path ?? []).flatMap((pose, i) => {
        const value = matrices[i];
        return pose.kind === kind && value
          ? [{ at: place(pose.at), value }]
          : [];
      });
    const idle = read("time").map(({ value }) => value);
    return [
      ...(follows(read("time")) ? (["time"] as const) : []),
      ...inputs.filter((kind) => follows(read(kind), idle)),
    ];
  };
  return stageSchema.parse({
    page: cleanText(page, 200),
    engine: raw.engine && text(raw.engine),
    canvases: raw.canvases.slice(0, 12).map((canvas) => ({
      ...canvas,
      kind: text(canvas.kind),
      position: text(canvas.position),
    })),
    draws: raw.draws,
    triangles: raw.triangles,
    passes: raw.passes,
    uniforms: Object.fromEntries(
      Object.entries(uniforms).map(([kind, names]) => [
        kind,
        names.slice(0, 24).map((name) => text(name.replace(/^block /, ""))),
      ]),
    ),
    scene: scene && {
      camera: scene.camera && {
        ...scene.camera,
        type: text(scene.camera.type),
        moves: moves(scene.path.map(({ matrix }) => matrix)),
      },
      path: scene.path
        .filter(({ kind }) => kind !== "time")
        .map(({ kind, at, position, rotation }) => ({
          kind,
          at,
          position,
          rotation,
        })),
      background: scene.background && text(scene.background),
      fog: scene.fog && text(scene.fog),
      toneMapping: text(scene.toneMapping),
      shadows: scene.shadows,
      lights: scene.lights.map((light) => ({
        ...light,
        type: text(light.type),
        color: text(light.color),
      })),
      objects: scene.objects.map(({ matrices, ...object }) => ({
        ...object,
        name: text(object.name),
        type: text(object.type),
        geometry: text(object.geometry),
        material: text(object.material),
        properties: Object.fromEntries(
          Object.entries(object.properties).map(([key, value]) => [
            text(key),
            text(value),
          ]),
        ),
        moves: moves(matrices),
      })),
      objectCount: scene.objectCount,
    },
    replay,
    missed: recording?.missed ?? 0,
    ...(raw.refused ? { refused: true } : {}),
    ...seen,
  });
}
