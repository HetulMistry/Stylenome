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
  /** The button or tab that was pressed, for click tracks. */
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
  }),
  /** How many elements moved exactly like this one. */
  uses: z.number(),
});

export const motionReportSchema = z.object({
  schemaVersion: z.literal("1"),
  sourceUrl: z.string(),
  title: z.string(),
  capturedAt: z.string(),
  libraries: z.array(z.string()),
  tracks: z.array(trackSchema),
  notes: z.array(z.string()),
});

export type Style = z.infer<typeof style>;
export type Keyframe = z.infer<typeof keyframeSchema>;
export type Track = z.infer<typeof trackSchema>;
export type MotionReport = z.infer<typeof motionReportSchema>;
