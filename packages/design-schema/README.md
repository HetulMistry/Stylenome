# Design schema

Check a computed style before adding it to a snapshot. Invalid observations include a path to the field that failed validation.

## Installation

[`@hetulmistry/stylenome-design-schema`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-design-schema) is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-design-schema
```

## Usage

```ts
import { observationSchema } from "@hetulmistry/stylenome-design-schema";

const observation = observationSchema.parse({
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
});
console.log(observation.value); // rgb(51, 102, 153)
if (
  observationSchema.safeParse({ ...observation, property: "padding" }).success
)
  throw new Error("Unexpected property");
```

Use `snapshotSchema` for an entire light-theme capture and `designSystemSchema` for version `0.1` reports. `safeParse` returns validation issues while `parse` throws. The schemas check structure. Callers remain responsible for checking that evidence IDs refer to real observations.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
