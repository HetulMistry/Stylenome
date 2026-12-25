import { z } from "zod";

export const triggers = ["load", "scroll", "hover", "focus", "click"] as const;
export type Trigger = (typeof triggers)[number];

const style = z.record(z.string(), z.string());
const keyframeSchema = z.object({
  offset: z.number().min(0).max(1),
  easing: z.string().optional(),
  style,
});
const trackSchema = z.object({
  id: z.string(),
  page: z.string(),
  trigger: z.enum(triggers),
  /** How the site drove it. "script" tracks were sampled frame by frame. */
  source: z.enum([
    "css-animation",
    "css-transition",
    "web-animation",
    "script",
    "state-change",
  ]),
  name: z.string().nullable(),
  control: z.string().nullable(),
  selector: z.string(),
  duration: z.number(),
  delay: z.number(),
  /** Null repeats forever. */
  iterations: z.number().nullable(),
  direction: z.enum(["normal", "reverse", "alternate", "alternate-reverse"]),
  easing: z.string(),
  keyframes: z.array(keyframeSchema).min(1),
  element: z.object({
    tag: z.string(),
    text: z.string(),
    width: z.number(),
    height: z.number(),
    style,
    /** What it looked like on the page. */
    image: z
      .string()
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
      .optional(),
  }),
  /** How many elements moved exactly like this one. */
  uses: z.number(),
});

const matrix = z.array(z.number()).length(16);
/** Something that follows an input instead of playing by itself. */
const linkSchema = z.object({
  id: z.string().regex(/^sn-l\d+$/),
  page: z.string(),
  input: z.enum(["scroll", "pointer"]),
  selector: z.string(),
  element: trackSchema.shape.element,
  x: z.number(),
  scripted: z.boolean(),
  properties: z.array(z.string()),
  /** Scroll positions in pixels between which it changes. */
  range: z.tuple([z.number(), z.number()]).nullable(),
  pinned: z.tuple([z.number(), z.number()]).nullable(),
  keyframes: z.array(keyframeSchema),
  /** The transform at rest and its change from the middle of the window to an edge. */
  response: z.object({ rest: matrix, x: matrix, y: matrix }).nullable(),
  cursor: z.boolean(),
});
export type Link = z.infer<typeof linkSchema>;

const cueSchema = z.object({
  track: z.string(),
  target: z.number().int().nonnegative(),
  start: z.number().nonnegative(),
  composite: z.enum(["replace", "add", "accumulate"]),
  fill: z.enum(["auto", "none", "both", "forwards", "backwards"]),
});
const sceneSchema = z.object({
  page: z.string(),
  trigger: z.enum(triggers),
  control: z.string().nullable(),
  linked: z.boolean(),
  targets: z.array(
    trackSchema.shape.element.extend({
      selector: z.string(),
      parent: z.number().int().nonnegative().nullable(),
      x: z.number(),
      y: z.number(),
    }),
  ),
  enter: z.array(cueSchema),
  exit: z.array(cueSchema),
});
export type Scene = z.infer<typeof sceneSchema>;
export type Cue = z.infer<typeof cueSchema>;

const legacyReport = z.object({
  schemaVersion: z.literal("1"),
  sourceUrl: z.string(),
  title: z.string(),
  capturedAt: z.string(),
  libraries: z.array(z.string()),
  tracks: z.array(trackSchema),
  notes: z.array(z.string()),
});

const point = z.array(z.number()).length(3);
const inputSchema = z.enum(["time", "scroll", "pointer", "drag"]);
/** A 3D scene, as far as the page's WebGL context and three.js reveal it. */
const picture = z
  .string()
  .max(1_500_000)
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/);

export const stageSchema = z.object({
  page: z.string(),
  engine: z.string().nullable(),
  canvases: z.array(
    z.object({
      kind: z.string(),
      width: z.number(),
      height: z.number(),
      position: z.string(),
    }),
  ),
  draws: z.number(),
  triangles: z.number(),
  passes: z.number(),
  /** Shader uniforms by the input they follow. */
  uniforms: z.partialRecord(inputSchema, z.array(z.string())),
  scene: z
    .object({
      camera: z
        .object({
          type: z.string(),
          fov: z.number().nullable(),
          near: z.number(),
          far: z.number(),
          position: point,
          rotation: point,
          moves: z.array(inputSchema),
        })
        .nullable(),
      path: z.array(
        z.object({
          kind: inputSchema,
          at: z.tuple([z.number(), z.number()]),
          position: point,
          rotation: point,
        }),
      ),
      background: z.string().nullable(),
      fog: z.string().nullable(),
      toneMapping: z.string(),
      shadows: z.boolean(),
      lights: z.array(
        z.object({
          type: z.string(),
          color: z.string(),
          intensity: z.number(),
          position: point,
        }),
      ),
      objects: z.array(
        z.object({
          name: z.string(),
          type: z.string(),
          geometry: z.string(),
          vertices: z.number(),
          material: z.string(),
          properties: z.record(z.string(), z.string()),
          instances: z.number(),
          position: point,
          size: z.number(),
          moves: z.array(inputSchema),
        }),
      ),
      objectCount: z.number(),
    })
    .nullable(),
  /** Compressed frames for scene.html, in base64. */
  replay: z
    .string()
    .max(20_000_000)
    .regex(/^[A-Za-z0-9+/=]+$/)
    .nullable()
    .default(null),
  /** GPU commands that could not be recorded. */
  missed: z.number(),
  /** The page asked for WebGL and the browser could not open it. */
  refused: z.boolean().optional(),
  /** The first screen of the page around the scene, as it was rendered. */
  preview: picture.optional(),
  /** Every input that was tried, and whether the replay answers it the same way. */
  interactions: z
    .array(
      z.object({
        input: inputSchema,
        status: z.enum(["replays", "differs", "unsure", "still"]),
        before: picture,
        after: picture,
      }),
    )
    .optional(),
});
export type SceneStage = z.infer<typeof stageSchema>;

export const motionReportSchema = z.discriminatedUnion("schemaVersion", [
  legacyReport,
  legacyReport.extend({
    schemaVersion: z.literal("2"),
    scenes: z.array(sceneSchema),
    links: z.array(linkSchema).optional(),
    stage: stageSchema.optional(),
  }),
]);

export type Style = z.infer<typeof style>;
export type Keyframe = z.infer<typeof keyframeSchema>;
export type Track = z.infer<typeof trackSchema>;
export type MotionReport = z.infer<typeof motionReportSchema>;
