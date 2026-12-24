# Design intelligence

Group equivalent opaque colors and typography values while retaining the observation IDs behind each count.

## Installation

[`@hetulmistry/stylenome-intelligence`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-intelligence) is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-intelligence
```

## Usage

```ts
import {
  frequencyAnalyzer,
  contrast,
} from "@hetulmistry/stylenome-intelligence";

const { colors } = frequencyAnalyzer.analyze([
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
]);
const primary = colors[0];
if (primary?.value !== "#336699") throw new Error("Expected normalized hex");
console.log(primary.evidenceIds); // ["heading"]
console.log(contrast(primary.value, "#ffffff").toFixed(2)); // 6.00
```

`frequencyAnalyzer.analyze` orders groups by descending count, then by value. Transparent and unrecognized colors are excluded. Use `parseColor` and `composite` with a known background for translucent colors. `contrast` expects two six-digit hex colors.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
