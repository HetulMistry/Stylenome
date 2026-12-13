import { designSystemSchema } from "@stylenome/design-schema";
import type { DesignSystem, Snapshot } from "@stylenome/design-schema";
import { frequencyAnalyzer } from "@stylenome/intelligence";

export function generate(snapshot: Snapshot): DesignSystem {
  return designSystemSchema.parse({
    schemaVersion: "0.1",
    kind: "fixture-design-observations",
    snapshot,
    ...frequencyAnalyzer.analyze(snapshot.observations),
  });
}
