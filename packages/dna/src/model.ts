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
const variantSchema = z.object({
  count: z.number(),
  style: record,
  states: z
    .array(
      z.object({
        state: z.string(),
        selector: z.string(),
        declarations: z.string(),
      }),
    )
    .optional(),
});
const componentGroupSchema = z.object({
  kind: z.string(),
  count: z.number(),
  variants: z.array(variantSchema),
});
const componentSectionSchema = z.object({
  components: z.array(componentGroupSchema),
  /** Only pages sampled at multiple widths, including their desktop baseline. */
  breakpoints: z
    .array(
      z.object({
        width: z.number(),
        components: z.array(componentGroupSchema),
      }),
    )
    .optional(),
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
  /** The evidence per page. Older scans only have the totals above. */
  audit: z
    .object({
      version: z.literal(1),
      checkedPages: z.number(),
      pagesWithProblems: z.number(),
      pages: z.array(
        z.object({
          path: z.string(),
          contrast: z.object({
            checked: z.number(),
            /** Text over pictures, whose contrast has no single value. */
            unmeasured: z.number(),
            failed: z.number(),
            failures: z.array(
              z.object({
                selector: z.string(),
                text: z.string(),
                background: z.string(),
                ratio: z.number(),
                required: z.number(),
                fontSize: z.number(),
                fontWeight: z.number(),
                count: z.number(),
              }),
            ),
          }),
          focus: z
            .object({
              stops: z.number(),
              visible: z.number(),
              samples: z.array(
                z.object({ selector: z.string(), indicator: z.string() }),
              ),
              missing: z.array(z.string()),
            })
            .nullable(),
          images: z.number(),
          imagesMissingAlt: z.number(),
          unnamedButtons: z.number(),
          landmarks: z.array(z.string()),
        }),
      ),
    })
    .optional(),
});
const layoutSchema = z.object({
  version: z.literal(1),
  /** The window the positions were measured in. */
  width: z.number(),
  pages: z.number(),
  grids: z.array(
    z.object({
      columns: z.number(),
      gap: z.number(),
      rowGap: z.number(),
      even: z.boolean(),
      width: z.number(),
      count: z.number(),
      pages: z.number(),
    }),
  ),
  /** The space between one kind of block and the next, by how common it is. */
  pairs: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      gap: z.number(),
      count: z.number(),
      share: z.number(),
      pages: z.number(),
    }),
  ),
  edges: z.array(
    z.object({
      x: z.number(),
      count: z.number(),
      share: z.number(),
      pages: z.number(),
    }),
  ),
  /** Typical space inside a group of text, and between groups. */
  proximity: z.object({ within: z.number(), between: z.number() }).nullable(),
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

export const brandAssetKinds = ["logo", "favicon", "social", "image"] as const;
export const brandAssetSchema = z.object({
  kind: z.enum(brandAssetKinds),
  /** Where the file was found. Absent for a logo drawn as inline SVG. */
  url: z.string().max(2048).nullable(),
  page: z.string().max(200),
  alt: z.string().max(160),
  width: z.number(),
  height: z.number(),
  /** The name of the saved copy, when the file could be kept. */
  file: z
    .string()
    .regex(/^[a-z0-9-]{1,40}\.(svg|png|jpg|gif|webp|avif|ico)$/)
    .nullable(),
});
export type BrandAsset = z.infer<typeof brandAssetSchema>;
export type ComponentGroup = z.infer<typeof componentGroupSchema>;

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

/** How the site behaves: what moves, when, and what it follows. */
export const experienceSchema = z.object({
  version: z.literal(1),
  character: z.string(),
  /** Plain sentences, each with the ID of the rule in motion.css. */
  moments: z
    .array(z.object({ when: z.string(), what: z.string(), ref: z.string() }))
    .max(40),
  timing: z
    .object({ shortest: z.number(), typical: z.number(), longest: z.number() })
    .nullable(),
  easings: z.array(z.string()),
  counts: z.object({
    entrances: z.number(),
    reveals: z.number(),
    scrollLinked: z.number(),
    pinned: z.number(),
    pointer: z.number(),
    hover: z.number(),
    press: z.number(),
  }),
  scene: z
    .object({
      summary: z.string(),
      camera: z.array(z.string()),
      materials: z.array(z.string()),
      replay: z.boolean(),
      preview: z.boolean().optional(),
      interactions: z
        .array(
          z.object({
            input: z.enum(["time", "scroll", "pointer", "drag"]),
            status: z.enum(["replays", "differs", "unsure", "still"]),
          }),
        )
        .optional(),
    })
    .nullable(),
  libraries: z.array(z.string()),
});
export type Experience = z.infer<typeof experienceSchema>;

const decisionsSchema = z
  .object({
    version: z.literal(1),
    principles: z
      .array(
        z.object({
          name: z.string(),
          trigger: z.string(),
          decision: z.string(),
          reason: z.string(),
          tradeoff: z.string(),
          evidence: z.array(z.string()).min(1),
        }),
      )
      .min(1)
      .max(4),
  })
  .optional();

const storedDnaSchema = z.object({
  schemaVersion: z.literal("1"),
  decisions: decisionsSchema,
  /** Earlier saved scans used this field for the same evidence. */
  taste: decisionsSchema,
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
  layout: layoutSchema.optional(),
  shape: shapeSchema,
  components: componentSectionSchema,
  motion: motionSchema,
  /** Only when motion was captured with the scan. */
  experience: experienceSchema.optional(),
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
    z.object({
      file: z.string(),
      path: z.string(),
      width: z.number(),
      /** The same page in parts, from the top, when it is a tall one. */
      tiles: z.array(z.string()).optional(),
      /** The average color of every block of the picture, row by row. */
      blocks: z
        .object({
          columns: z.number().int().min(1).max(64),
          colors: z.string().regex(/^([\da-f]{6})*$/),
        })
        .optional(),
    }),
  ),
  brand: z.object({ assets: z.array(brandAssetSchema).max(40) }).optional(),
  /** Set on mashups: which scan each part came from. */
  provenance: record.nullable(),
});
export const siteDnaSchema = storedDnaSchema.transform(({ taste, ...dna }) => {
  if (taste && !dna.decisions) dna.decisions = taste;
  return dna;
});
export type SiteDna = z.infer<typeof siteDnaSchema>;

export const briefSchema = z.object({
  model: z.string(),
  writtenAt: z.string(),
  sections: z.array(
    z.object({ id: z.string(), title: z.string(), body: z.string() }),
  ),
  skipped: z.array(z.string()),
});
export type Brief = z.infer<typeof briefSchema>;
export type TypeStep = z.infer<typeof typeStepSchema>;
export type DnaColor = z.infer<typeof colorSchema>;
