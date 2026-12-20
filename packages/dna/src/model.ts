import { z } from "zod";

export const colorRoles = [
  "background",
  "surface",
  "text",
  "muted",
  "accent",
  "accent-text",
  "accent-alt",
  "border",
  "other",
] as const;
export type ColorRole = (typeof colorRoles)[number];

const colorSchema = z.object({
  hex: z.string().regex(/^#[\da-f]{6}$/),
  role: z.enum(colorRoles),
  uses: z.number(),
});
const typeStepSchema = z.object({
  role: z.string(),
  size: z.number(),
  lineHeight: z.number().nullable(),
  weight: z.number(),
  letterSpacing: z.string(),
  transform: z.string(),
});
const record = z.record(z.string(), z.string());

const colorSectionSchema = z.object({
  colors: z.array(colorSchema),
  gradients: z.array(z.string()),
  dark: z.array(colorSchema).nullable(),
});
const typographySchema = z.object({
  families: z.array(
    z.object({
      role: z.enum(["body", "heading", "mono"]),
      name: z.string(),
      stack: z.string(),
    }),
  ),
  scale: z.array(typeStepSchema),
  mobileScale: z.array(typeStepSchema),
  weights: z.array(z.number()),
});
const spacingSchema = z.object({
  base: z.number(),
  scale: z.array(z.number()),
  gap: z.number(),
  sectionPadding: z.number(),
  containerWidth: z.number().nullable(),
  columns: z.array(z.number()),
  grid: z.number(),
  flex: z.number(),
  header: z.object({ position: z.string(), height: z.number() }).nullable(),
});
const shapeSchema = z.object({
  radii: z.array(z.number()),
  controlRadius: z.number(),
  cardRadius: z.number(),
  pill: z.boolean(),
  shadows: z.array(z.string()),
  depth: z.enum(["flat", "borders", "shadows", "borders-and-shadows"]),
  backdropBlur: z.boolean(),
});
const componentSectionSchema = z.object({
  components: z.array(
    z.object({
      kind: z.string(),
      count: z.number(),
      variants: z.array(z.object({ count: z.number(), style: record })),
    }),
  ),
  states: z.array(
    z.object({
      state: z.string(),
      selector: z.string(),
      declarations: z.string(),
    }),
  ),
});
const motionSchema = z.object({
  durations: z.array(z.number()),
  easings: z.array(z.string()),
  properties: z.array(z.string()),
  keyframes: z.array(z.string()),
  reducedMotion: z.boolean(),
});
const responsiveSchema = z.object({
  breakpoints: z.array(z.number()),
  fluidType: z.boolean(),
  containerQueries: z.boolean(),
  viewports: z.array(
    z.object({
      width: z.number(),
      headingSize: z.number().nullable(),
      bodySize: z.number().nullable(),
      sidePadding: z.number().nullable(),
      maxColumns: z.number(),
      navLinks: z.number(),
      menuButton: z.boolean(),
      horizontalScroll: z.boolean(),
    }),
  ),
});
const voiceSchema = z.object({
  headlines: z.array(z.string()),
  actions: z.array(z.string()),
  casing: z.enum(["sentence", "title", "upper", "lower", "mixed"]),
  wordsPerSentence: z.number(),
  person: z.enum(["you", "we", "both", "neutral"]),
});
const accessibilitySchema = z.object({
  contrastChecked: z.number(),
  contrastFailures: z.number(),
  focusStyles: z.boolean(),
  imagesMissingAlt: z.number(),
  images: z.number(),
  landmarks: z.array(z.string()),
});

const themeSchema = z.object({
  name: z.string().max(80),
  trigger: z.string().max(120),
  colors: z.array(colorSchema),
  styles: record,
  motion: record,
  reduced: record,
  transitions: record,
  truncated: z.boolean(),
});
export type Theme = z.infer<typeof themeSchema>;
const themePageSchema = z.object({
  path: z.string(),
  variants: z.array(themeSchema).min(1).max(14),
  notes: z.array(z.string()),
});
export type ThemePage = z.infer<typeof themePageSchema>;

export const dnaDomains = [
  "color",
  "typography",
  "spacing",
  "shape",
  "components",
  "motion",
  "responsive",
  "voice",
  "accessibility",
  "themes",
  "variables",
  "pages",
] as const;
const statement = z.string().trim().min(1).max(360);
const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
export const constructionSchema = z
  .object({
    summary: statement,
    defaults: z.record(
      z.string().regex(/^(duration|easing|component-[0-9]+)$/),
      z.number().int().nonnegative(),
    ),
    sections: z
      .array(
        z
          .object({
            domain: z.enum(dnaDomains),
            name: statement.max(80),
            rule: statement,
            confidence: z.enum(["low", "medium", "high"]),
            evidence: z.array(z.string().max(160)).min(1).max(6),
          })
          .strict(),
      )
      .length(dnaDomains.length),
    tokens: z
      .array(z.object({ name: identifier, source: identifier }).strict())
      .max(48),
  })
  .strict();

export const siteDnaSchema = z.object({
  schemaVersion: z.literal("1"),
  construction: constructionSchema
    .extend({
      version: z.literal(1),
      model: z.string(),
      vision: z.boolean(),
    })
    .optional(),
  sourceUrl: z.string(),
  title: z.string(),
  description: z.string(),
  capturedAt: z.string(),
  themes: z
    .object({ version: z.literal(1), pages: z.array(themePageSchema).max(4) })
    .optional(),
  color: colorSectionSchema,
  typography: typographySchema,
  spacing: spacingSchema,
  shape: shapeSchema,
  components: componentSectionSchema,
  motion: motionSchema,
  responsive: responsiveSchema,
  voice: voiceSchema,
  accessibility: accessibilitySchema,
  variables: record,
  pages: z.array(
    z.object({
      path: z.string(),
      title: z.string(),
      sections: z.array(z.string()),
    }),
  ),
  coverage: z.object({
    discovered: z.number(),
    scanned: z.number(),
    fromSitemap: z.number(),
    notes: z.array(z.string()),
  }),
  screenshots: z.array(
    z.object({ file: z.string(), path: z.string(), width: z.number() }),
  ),
  /** Set on mashups: which scan each part came from. */
  provenance: record.nullable(),
});
export type SiteDna = z.infer<typeof siteDnaSchema>;

/** The in-depth design reading an AI model wrote from a scan. */
export const briefSchema = z.object({
  model: z.string(),
  writtenAt: z.string(),
  sections: z.array(
    z.object({ id: z.string(), title: z.string(), body: z.string() }),
  ),
  /** Parts the model could not write. */
  skipped: z.array(z.string()),
});
export type Brief = z.infer<typeof briefSchema>;
export type TypeStep = z.infer<typeof typeStepSchema>;
export type DnaColor = z.infer<typeof colorSchema>;
