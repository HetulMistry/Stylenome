import type { Aggregate, Observation } from "@stylenome/design-schema";
import { normalizeColor } from "./color.js";

export {
  accentText,
  contrastWarnings,
  chroma,
  contrast,
  rotateHue,
  shiftedColor,
} from "@stylenome/design-schema";
export { composite, normalizeColor, parseColor, tidyColors } from "./color.js";
export type { Color } from "./color.js";

export interface Analyzer<TInput, TOutput> {
  readonly id: string;
  analyze(input: TInput): TOutput;
}

type FontProperty = Extract<
  Observation["property"],
  "font-family" | "font-size" | "font-weight" | "line-height"
>;

function group<T extends Aggregate>(
  map: Map<string, T>,
  key: string,
  seed: T,
  evidenceId: string,
) {
  const entry = map.get(key) ?? seed;
  entry.count++;
  entry.evidenceIds.push(evidenceId);
  map.set(key, entry);
}

function ordered<T extends Aggregate>(map: Map<string, T>): T[] {
  return [...map.values()].sort(
    (a, b) =>
      b.count - a.count ||
      (a.value < b.value ? -1 : a.value === b.value ? 0 : 1),
  );
}

export const frequencyAnalyzer = {
  id: "computed-style-frequency",
  analyze(observations: readonly Observation[]) {
    const normalized = new Map<string, string | undefined>();
    const colors = new Map<string, Aggregate>();
    const typography = new Map<
      string,
      Aggregate & { property: FontProperty }
    >();
    for (const observation of observations) {
      const { id, property, value } = observation;
      if (property === "color" || property === "background-color") {
        if (!normalized.has(value))
          normalized.set(value, normalizeColor(value));
        const color = normalized.get(value);
        if (color)
          group(colors, color, { value: color, count: 0, evidenceIds: [] }, id);
      } else {
        group(
          typography,
          `${property}:${value}`,
          { property, value, count: 0, evidenceIds: [] },
          id,
        );
      }
    }
    return { colors: ordered(colors), typography: ordered(typography) };
  },
} satisfies Analyzer<
  readonly Observation[],
  {
    colors: Aggregate[];
    typography: (Aggregate & { property: FontProperty })[];
  }
>;
