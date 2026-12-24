# Architecture

Stylenome uses a TypeScript monorepo with a modular application and a separate worker. Node packages compile to explicit ESM exports. Turborepo builds dependency packages first. Astro consumes the same API client and type boundaries as other TypeScript consumers.

```mermaid
flowchart TD
  Web["Web landing page"] -.-> API["Fastify API"]
  API --> DB["PostgreSQL and pg-boss"]
  DB --> Worker["Worker"]
  CLI["Standalone CLI"] --> Core["Fixture scan pipeline"]
  Worker --> Core
  Worker --> DB
  API --> Scanner["Scanner container"]
  Worker --> Scanner
  Scanner --> Egress["Egress gateway"]
  Core --> Browser["Isolated Chromium context"]
  Core --> Storage["Local artifact storage"]
```

The API creates a scan and its pg-boss job in one PostgreSQL transaction. The worker acquires a per-scan advisory lock, records lifecycle events, and passes a signal to the bounded pipeline. The worker commits the terminal state, page metadata, observations, and artifact references together. Files are atomically renamed by key and are rewritten on redelivery when a scan is still active. A crash after writing a file and before committing its reference can leave unreferenced files. A terminal queue failure after all infrastructure retries can require manual investigation.

Accounts, sessions and login counts go through small store interfaces in `apps/api`. The server keeps accounts, bookmarks and design records in PostgreSQL, design files in MongoDB and counts in Redis. Local mode uses files by default, and the same databases with `MONGODB_URL`. See [database storage](docs/adr/0016-databases.md).

With `STYLENOME_SCANNER_URL`, the API and worker send public scans to `apps/scanner`. It runs the same `@stylenome/core` functions in a container without secrets and streams progress, files and the result back as JSON lines. Closing the request stops the scan. The scanner opens one session on the egress gateway for each scan, and the proxy closes with it.

Local mode replaces the server's scan tables and the worker with an in-memory store inside the API process. It implements the same database port, so the web client and HTTP contract are unchanged. Scans run one at a time, and public pages load through the filtering proxy in `@stylenome/security`. A site scan reads its first four pages one after the other and the rest three at a time. It keeps results in the order the pages were taken, so the design file does not depend on which page answers first.

The worker shares one browser between its fixture jobs and gives each job its own context. Each public website gets a browser and proxy of its own. See [performance](docs/performance.md).

For fixture scans, a browser context serves the bundled fixture from local bytes at an exact synthetic URL. The static metadata stage uses Cheerio. The browser stage samples a bounded set of DOM nodes and CSS properties under a fixed light viewport. The extractor records original computed values and bounds, selectors, evidence IDs, source URL, and extraction version. Color normalization converts opaque RGB to hexadecimal. The analyzer counts colors and typography values and links each aggregate to its underlying observations. No confidence score or inferred semantic label is generated.

The Zod result schema carries a version and an extension map. The database keeps metadata and observations in queryable rows, with binary screenshots and generated exports in filesystem storage. JSON includes the structured result. CSS exports only normalized observed color values. AI is disabled by default and is independent of the scan path.

Host binding, browser sandbox configuration, and future SSRF requirements are documented in [SECURITY.md](SECURITY.md). [Architecture decisions](docs/adr/README.md) record the scope and evolution path.
