# Stylenome

Stylenome is an open-source, self-hostable foundation for deriving reusable brand kits and design systems from websites. The current scan runs the bundled design fixture in Chromium and produces evidence-backed color and typography observations, JSON and CSS exports, and a screenshot. It uses the same extraction pipeline from the CLI and the PostgreSQL-backed worker.

## Try it without a database

Use Node.js 24 LTS and pnpm 12.29.0.

```sh
pnpm install
pnpm exec playwright install chromium
pnpm dev:local
```

Open [Scan a website](http://127.0.0.1:3000/scan), enter a public page, and read its colors, typography, and screenshot. JSON and CSS exports are in the report. Local mode keeps projects and scans in memory, so restarting clears them. Artifact files stay in `STORAGE_ROOT`.

Accounts are stored in `STORAGE_ROOT/accounts.json` with salted password hashes, and saved designs in `STORAGE_ROOT/library`. Restarting logs you out. Outside `NODE_ENV=production`, local mode creates the test account `test@stylenome.local` and shows it on the login page. Set `STYLENOME_DEV_LOGIN=false` to turn that off.

Both scans run page scripts and scroll through each page, so content that appears on scroll is read. Reveal effects are not allowed to play backwards, and anything still hidden below the first screen is shown before reading.

## All text of a whole website

```sh
pnpm build:cli
node apps/cli/dist/index.js scrape https://example.com --out ./scrape
```

This visits every page reachable from the sitemap and same-site links, including query and `#/` addresses, up to 500 pages (`--max-pages` raises this to at most 5,000). It saves `CONTENT.md` with the text of all pages, plus each page's Markdown, server HTML and rendered HTML. Text in closed panels, tabs, "load more" lists, frames, attributes, metadata and rotating headlines is included. `report.json` lists what was not read: failed pages, robots.txt exclusions, limits, non-page files such as PDFs, and other sites.

In the dashboard, keep "Also save all text from every page" checked, then download "All website text" from the design.

Not included: screens behind a login, text drawn inside images or canvas, and content that needs a form or a non-GET request.

## Design DNA of a whole website

With `pnpm dev:local` running, open [Log in](http://127.0.0.1:3000/login) and sign up, or use the development test login shown on that page. Enter a website address in the dashboard.

Stylenome reads robots.txt and the sitemap, follows the site's own links, and tries a few conventional paths such as `/pricing` and `/login`. It reads up to 30 public pages in Chromium, the first four at desktop, tablet and mobile widths. The result is a design file with the inferred design philosophy and UX principles, color roles, type scales, spacing, shape, component recipes, interaction states, responsive behavior, motion, content voice, accessibility notes, page patterns and reference screenshots. The measurements are deterministic and no AI service is involved. The principles are rules applied to those measurements, so treat them as informed readings rather than the designer's intent.

Each design has a link ending in `DESIGN.md` and downloads named `DESIGN.md`, `CLAUDE.md` or `AGENTS.md`. Give a coding agent on the same computer the link, for example: "Read the design file at <link> and build me an app in this design." The link points at your machine, so hosted assistants cannot open it. Attach the downloaded file there instead. Anyone who can reach the API and knows a link can read that design and its screenshots.

The dashboard keeps a scan history and a library of saved designs. A mashup takes color, typography, spacing, shape, components, motion, responsive behavior and voice from different scans, with an optional accent color or hue shift.

Screens behind a login are not read. Only GET requests leave the scanned page, so sites that load content another way may be incomplete. Scan sites you are allowed to analyze, and give your own product its own name, copy, logo and imagery.

## Run locally

Use Node.js 24 LTS, pnpm 12.29.0, and Docker Compose or a local PostgreSQL instance. Install Chromium through Playwright. Use a regular OS user with Chromium sandbox support.

```sh
pnpm install
pnpm setup
pnpm exec playwright install chromium
pnpm infra:up
pnpm build:services
pnpm db:migrate
pnpm dev
```

The landing page is available on [port 3000](http://127.0.0.1:3000). The API provides [readiness](http://127.0.0.1:4000/ready) and [OpenAPI JSON](http://127.0.0.1:4000/api/v1/openapi.json). The interactive report uses a static selection of colors and type from the bundled fixture. Select a swatch, font or size to inspect its CSS and copy the value. Export CSS downloads the color variables. For development without Compose, set `DATABASE_URL` in `.env` and run the same migration against that database.

To start just the landing page after installing dependencies, run `pnpm exec turbo run dev --filter=@stylenome/web`. This builds the shared packages first. The sample requires no API or database.

## Run a fixture scan without PostgreSQL

```sh
pnpm build:cli
node apps/cli/dist/index.js doctor
node apps/cli/dist/index.js scan --out ./data
node apps/cli/dist/index.js export <artifact-key> --from ./data
```

The scan prints artifact keys and SHA-256 hashes. Supply a JSON or CSS artifact key to the export command. To use the API, create a project for `https://stylenome.test/`, send a single-page scan request, and poll the scan ID for status and artifact references. [API examples](docs/api/foundation.md)

## Self-host

Run `pnpm install` and retain the generated lockfile before building the containers. Copy `.env.example` to `.env` or use `pnpm setup`. Configure `POSTGRES_PASSWORD` using URL-safe characters and run `docker compose up -d --build`. The migration service runs before the API. The stack uses separate persistent database and artifact volumes and binds the web and API ports to loopback. See the [deployment guide](docs/deployment/local-compose.md) for sandbox support and operational details.

## Repository

| Area                    | Responsibility                                                      |
| ----------------------- | ------------------------------------------------------------------- |
| `apps/web`              | Next.js landing page and interactive fixture report                 |
| `apps/api`              | Fastify project and scan endpoints, request validation, and OpenAPI |
| `apps/worker`           | PostgreSQL-backed fixture execution                                 |
| `apps/cli`              | Standalone fixture analysis, website scraping, artifacts            |
| `packages/`             | Contracts, deterministic engines, and infrastructure adapters       |
| `infrastructure/`       | Docker build stages                                                 |
| `tests/`, `benchmarks/` | Controlled verification and fixture timing                          |

Local mode scans public pages and websites. The CLI `scrape` command crawls public websites; its `scan` command and the PostgreSQL-backed worker accept the fixture URL only. Public scans through the worker, semantic tokens, component inference, authenticated deployment, and optional AI integrations are tracked in the [roadmap](ROADMAP.md). Read the [architecture](ARCHITECTURE.md), [repository map](docs/architecture/repository-map.md), and [security model](SECURITY.md) before extending the system.

[Contributing](CONTRIBUTING.md) · [Apache-2.0 license](LICENSE)
