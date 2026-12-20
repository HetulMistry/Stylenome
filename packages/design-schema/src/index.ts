export * from "./palette.js";
import { z } from "zod";

export const properties = [
  "color",
  "background-color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
] as const;
// Elements read per page, and so the bound on observations in one snapshot.
export const maxElements = 1000;
export const classification = z.enum([
  "declared",
  "observed",
  "inferred",
  "recommended",
  "user-defined",
]);
export const viewportSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export const observationSchema = z.object({
  id: z.string(),
  classification: z.literal("observed"),
  sourceUrl: z.url(),
  selector: z.string(),
  tag: z.string(),
  property: z.enum(properties),
  value: z.string().min(1).max(512),
  bounds: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  method: z.literal("chromium-computed-style"),
  extractorVersion: z.literal("1"),
});
export const snapshotSchema = z.object({
  id: z.uuid(),
  sourceUrl: z.url(),
  viewport: viewportSchema,
  theme: z.literal("light"),
  capturedAt: z.iso.datetime(),
  metadata: z.object({
    title: z.string(),
    description: z.string().nullable(),
    canonical: z.url().nullable(),
    assets: z.array(z.url()),
  }),
  observations: z.array(observationSchema).max(maxElements * properties.length),
});
export const aggregateSchema = z.object({
  value: z.string(),
  count: z.number().int().positive(),
  evidenceIds: z.array(z.string()).min(1),
});
export const designSystemSchema = z.object({
  schemaVersion: z.literal("0.1"),
  kind: z.enum(["fixture-design-observations", "page-design-observations"]),
  snapshot: snapshotSchema,
  colors: z.array(
    aggregateSchema.extend({ value: z.string().regex(/^#[\da-f]{6}$/) }),
  ),
  typography: z.array(
    aggregateSchema.extend({
      property: z.enum([
        "font-family",
        "font-size",
        "font-weight",
        "line-height",
      ]),
    }),
  ),
  extensions: z.record(z.string(), z.unknown()).default({}),
});
export type Observation = z.infer<typeof observationSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type DesignSystem = z.infer<typeof designSystemSchema>;
export type Aggregate = z.infer<typeof aggregateSchema>;

export type {
  DesignEntityKind,
  DesignEntityReference,
  DesignRelationship,
  EvidenceReference,
} from "./relationships.js";
