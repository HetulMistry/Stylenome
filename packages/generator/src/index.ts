import { designSystemSchema } from "@stylenome/design-schema";
import type { DesignSystem, Snapshot } from "@stylenome/design-schema";
import { frequencyAnalyzer } from "@stylenome/intelligence";

export function generate(
  snapshot: Snapshot,
  kind: DesignSystem["kind"] = "fixture-design-observations",
): DesignSystem {
  return designSystemSchema.parse({
    schemaVersion: "0.1",
    kind,
    snapshot,
    ...frequencyAnalyzer.analyze(snapshot.observations),
  });
}
