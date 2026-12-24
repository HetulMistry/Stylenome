# Design DNA

Inspect stylesheet features, derive design tokens from captured pages and compare two design fingerprints. Start with a CSS string to inspect how a theme uses custom properties.

## Installation

[`@hetulmistry/stylenome-dna`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-dna) is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-dna
```

## Usage

```ts
import { readCss, resolveVariables } from "@hetulmistry/stylenome-dna";

const facts = readCss(
  ":root { --accent: #336699; } a { color: var(--accent); }",
);
const color = resolveVariables("var(--accent)", facts.variables);
if (color !== "#336699") throw new Error("Expected the accent color");
console.log(facts.variableUses.get("--accent")); // 1
```

`readCss` is a tolerant stylesheet reader. It keeps the first root definition and does not evaluate the full cascade. `resolveVariables` returns `null` for unresolved values. For page analysis, supply captures and CSS facts to `analyzeSite`, then pass two `SiteDna` results to `compareDna`. These functions do not fetch sites.

The default median calculation uses TypeScript. Set `STYLENOME_WASM=1` to use the bundled WebAssembly kernel for 512–65,536 samples. The Node entry point uses `node:fs` to load it.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
