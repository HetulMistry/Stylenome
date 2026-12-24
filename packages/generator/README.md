# Design system generator

Build a versioned report from a captured snapshot. The result keeps the original observations alongside ranked colors and typography.

## Installation

[`@hetulmistry/stylenome-generator`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-generator) is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-generator
```

## Usage

```ts
import { generate } from "@hetulmistry/stylenome-generator";

const report = generate(
  {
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
  "page-design-observations",
);
if (report.colors[0]?.evidenceIds[0] !== "heading")
  throw new Error("Missing source reference");
console.log(report.colors[0].value); // #336699
```

`generate(snapshot, kind)` defaults to `fixture-design-observations`. Pass `page-design-observations` for a page capture. Supply a validated `Snapshot` from Stylenome’s design schema. The generated report is validated before return. No browser or network access is required.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
