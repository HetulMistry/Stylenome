# API contracts

Zod schemas and TypeScript types for the requests and responses of a self-hosted Stylenome API.

## Installation

`@hetulmistry/stylenome-contracts` is an experimental ESM package with TypeScript declarations for Node.js 24.12. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-contracts
```

## Usage

```ts
import { siteScanInput } from "@hetulmistry/stylenome-contracts";

const request = siteScanInput.parse({ url: "https://fixture.example/" });
if (request.motion) throw new Error("Motion is off unless you ask for it");
console.log(request.maxPages);
```

Schemas reject unknown fields. `version` is the application version these contracts were written for, not the version of this package.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
