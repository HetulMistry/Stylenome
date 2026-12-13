import type { Aggregate, Observation } from "@stylenome/design-schema";

export interface Analyzer<TInput, TOutput> {
  readonly id: string;
  analyze(input: TInput): TOutput;
}

export function normalizeColor(value: string): string | undefined {
  const rgb = /^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/.exec(value);
  if (!rgb) return undefined;
  const channels = rgb.slice(1).map(Number);
  if (channels.some((channel) => channel > 255)) return undefined;
  return (
    "#" +
    channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")
  );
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
    const colors = new Map<string, Aggregate>();
    const typography = new Map<
      string,
      Aggregate & { property: FontProperty }
    >();
    for (const observation of observations) {
      const { id, property, value } = observation;
      if (property === "color" || property === "background-color") {
        const color = normalizeColor(value);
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
