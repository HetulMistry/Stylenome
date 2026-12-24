# Motion timelines

Sample a CSS animation at an exact time without a running browser, clock or animation loop.

## Installation

[`@hetulmistry/stylenome-motion`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-motion) is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-motion
```

## Usage

```ts
import { animate, delay, mixValue } from "@hetulmistry/stylenome-motion";

const slide = animate(400, (progress) => mixValue("0px", "80px", progress));
const entrance = delay(100, slide);
if (entrance.frame(300) !== "40px") throw new Error("Expected midpoint");
console.log(entrance.duration); // 500
```

Durations and frame times are milliseconds. `animate` clamps progress to the range 0–1. Use `seq` to chain animations and `par` to sample several at once. `mixValue` switches at halfway when the value formats differ. Browser collection helpers need a page context.

The timeline model draws on [Reanimate](https://github.com/reanimate/reanimate) (Unlicense) and is implemented in TypeScript for CSS frames.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
