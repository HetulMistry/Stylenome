# Design exporters

Turn a Stylenome report into CSS custom properties or a formatted JSON document.

## Installation

[`@hetulmistry/stylenome-exporters`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-exporters) is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-exporters
```

## Usage

```ts
import { cssExport, jsonExport } from "@hetulmistry/stylenome-exporters";

const report = {
  schemaVersion: "0.1",
  kind: "fixture-design-observations",
  snapshot: {
    id: "036f373a-b41b-4019-9d7c-ef9315b47bf6",
    sourceUrl: "https://fixture.example/",
    viewport: { width: 1280, height: 720 },
    theme: "light",
    capturedAt: "2026-01-01T00:00:00Z",
    metadata: {
      title: "Sample",
      description: null,
      canonical: null,
      assets: [],
    },
    observations: [
      {
        id: "heading",
        classification: "observed",
        sourceUrl: "https://fixture.example/",
        selector: "h1",
        tag: "h1",
        property: "color",
        value: "rgb(51, 102, 153)",
        bounds: { x: 16, y: 16, width: 240, height: 32 },
        method: "chromium-computed-style",
        extractorVersion: "1",
      },
    ],
  },
  colors: [{ value: "#336699", count: 1, evidenceIds: ["heading"] }],
  typography: [],
  extensions: {},
} satisfies Parameters<typeof cssExport.export>[0];

const css = cssExport.export(report);
if (!css.includes("--observed-color-336699: #336699;"))
  throw new Error("Expected a CSS variable");
console.log(css);
console.log(jsonExport.export(report));
```

Both exporters validate the report and throw on invalid input. CSS contains only observed colors under `:root`. JSON includes the full snapshot, including URLs and selectors. Review those fields before sharing an export.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
