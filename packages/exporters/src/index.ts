import { designSystemSchema } from "@stylenome/design-schema";
import type { DesignSystem } from "@stylenome/design-schema";

export interface Exporter {
  readonly format: "json" | "css";
  export(input: DesignSystem): string;
}

export const jsonExport: Exporter = {
  format: "json",
  export: (input) =>
    JSON.stringify(designSystemSchema.parse(input), null, 2) + "\n",
};
export const cssExport: Exporter = {
  format: "css",
  export(input) {
    const { colors } = designSystemSchema.parse(input);
    const lines = colors.map(
      ({ value }) => `  --observed-color-${value.slice(1)}: ${value};`,
    );
    return [":root {", ...lines, "}", ""].join("\n");
  },
};
