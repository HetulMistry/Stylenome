# API client

A typed client for a self-hosted Stylenome API. It covers accounts, scans, schedules, comparisons, mashups and downloads.

## Installation

`@hetulmistry/stylenome-api-client` is an experimental ESM package with TypeScript declarations for Node.js 24.12 and browsers. [Configure GitHub Packages and sign in](https://github.com/HetulMistry/Stylenome/blob/main/docs/github-packages.md#install-a-released-package), then run

```sh
npm install @hetulmistry/stylenome-api-client
```

## Usage

```ts
import { createApiClient } from "@hetulmistry/stylenome-api-client";

const api = createApiClient("http://127.0.0.1:4000");
const id = "036f373a-b41b-4019-9d7c-ef9315b47bf6";
const url = api.designDownload(id, "figma-tokens.zip");
if (!url.endsWith(`/api/v1/library/${id}/figma-tokens.zip`))
  throw new Error("Expected a download address");
console.log(url);
```

After `await api.login(email, password)`, start a scan with `scanSite`, repeat it with `scheduleItem` and read the result with `libraryItem`. A refused request throws `ApiRequestError`, which has the API's error code and the HTTP status.

The API identifies you by a session cookie. A browser on the configured web origin sends it on its own. Node.js keeps no cookies, so pass the session yourself: `createApiClient(url, { cookie, origin })`, where `cookie` comes from the `Set-Cookie` header of a login and `origin` is the configured web origin. Keep the cookie out of source control.

[Stylenome](https://github.com/HetulMistry/Stylenome) · [Apache-2.0](https://github.com/HetulMistry/Stylenome/blob/main/LICENSE)
