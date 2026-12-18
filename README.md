# Stylenome

Stylenome is an open-source, self-hostable foundation for deriving reusable brand kits and design systems from websites. The current scan runs the bundled design fixture in Chromium and produces evidence-backed color and typography observations, JSON and CSS exports, and a screenshot. It uses the same extraction pipeline from the CLI and the PostgreSQL-backed worker.

## Try it without a database

Use Node.js 24 LTS and Bun 1.4.5. Bun manages the existing workspaces and runs the Astro web app. Node runs the API, worker and CLI. When switching from pnpm, start with a clean checkout or remove the old root and workspace `node_modules` directories before installing. Use the committed `bun.lock` for frozen CI and Docker installs.

The web app reads `PUBLIC_STYLENOME_API_URL` at build time and defaults to `http://127.0.0.1:4000`. Local builds also accept the previous `NEXT_PUBLIC_STYLENOME_API_URL`.

```sh
bun install
bun run playwright install chromium
bun run dev:local
```

Open [Scan a website](http://127.0.0.1:3000/scan), enter a public page, and read its colors, typography, and screenshot. JSON and CSS exports are in the report. Local mode keeps transient projects and scan jobs in memory. Accounts, saved dashboard entries and artifacts persist under `STORAGE_ROOT` (default `./data`). Back up this directory before changing storage settings.

For existing local accounts, run only `bun run dev:local` and open [Log in](http://127.0.0.1:3000/login). The default development server redirects `localhost:3000` to this origin for cookie and origin checks. Stop `bun run dev` first because it uses the same ports and a separate operator account directory.

Accounts are stored in `STORAGE_ROOT/accounts.json` with salted password hashes, and saved designs in `STORAGE_ROOT/library`. JWT sessions survive restarts for up to seven days. Logout revokes the current token. Protect `STORAGE_ROOT/sessions.json` like a password because it contains the signing key. Outside `NODE_ENV=production`, local mode creates the test account `test@stylenome.local` and shows it on the login page. Set `STYLENOME_DEV_LOGIN=false` to turn that off.

Both scans run page scripts and scroll through each page, so content that appears on scroll is read. Reveal effects are not allowed to play backwards, and anything still hidden below the first screen is shown before reading.

## All text of a whole website

```sh
bun run build:cli
node apps/cli/dist/index.js scrape https://example.com --out ./scrape
```

This visits every page reachable from the sitemap and same-site links, including query and `#/` addresses, up to 500 pages (`--max-pages` raises this to at most 5,000). It saves `CONTENT.md` with the text of all pages, plus each page's Markdown, server HTML and rendered HTML. Text in closed panels, tabs, "load more" lists, frames, attributes, metadata and rotating headlines is included. `report.json` lists what was not read: failed pages, robots.txt exclusions, limits, non-page files such as PDFs, and other sites.

In the dashboard, keep "Also save all text from every page" checked, then download "All website text" from the design.

Not included: screens behind a login, text drawn inside images or canvas, and content that needs a form or a non-GET request.

## Design DNA of a whole website

With `bun run dev:local` running, open [Log in](http://127.0.0.1:3000/login) and sign up, or use the development test login shown on that page. Enter a website address in the dashboard.

Stylenome reads robots.txt and the sitemap, follows the site's own links, and tries a few conventional paths such as `/pricing` and `/login`. It reads up to 30 public pages in Chromium, the first four at desktop, tablet and mobile widths. The result is a design file with the inferred design philosophy and UX principles, color roles, type scales, spacing, shape, component recipes, interaction states, responsive behavior, motion, content voice, accessibility notes, page patterns and reference screenshots. The measurements are deterministic. The principles are rules applied to those measurements, so treat them as informed readings rather than the designer's intent. When an AI model is configured (see below), it also writes an in-depth design brief from the measurements, the text and the screenshots.

Each design has a link ending in `DESIGN.md` and downloads named `DESIGN.md`, `CLAUDE.md` or `AGENTS.md`. Give a coding agent on the same computer the link, for example: "Read the design file at <link> and build me an app in this design." The link points at your machine, so hosted assistants cannot open it. Attach the downloaded file there instead. Anyone who can reach the API and knows a link can read that design and its screenshots.

### In-depth design brief

DESIGN.md alone holds measurements: tokens, scales, recipes. The philosophy of a platform, how it is organized, how its screens are composed and how it behaves is a reading of those measurements, and an AI model writes it. With a model configured, every finished scan gets a **design brief** in five parts: the design philosophy; information architecture and navigation; visual language and layout; interaction, content and experience; and how to apply the design to new screens. Each part is one request, so none is cut short, and the model sees the measurements, up to 20,000 characters of the saved website text and up to three screenshots. The brief is saved with the design as `brief.json`, added to DESIGN.md, CLAUDE.md and AGENTS.md as "In-depth design brief", and shown on the design page, where "Rewrite the brief" runs it again. Scans stay usable while it is being written. A free model can need several minutes, and a part that fails is named and skipped.

Turn it on in `.env` and restart the API:

```sh
STYLENOME_AI_PROVIDER=openrouter
STYLENOME_AI_API_KEY=<your OpenRouter key>
STYLENOME_AI_MODEL=openrouter/free
```

`openrouter/free` lets OpenRouter pick whichever free model is available, and quality varies with that choice. For more consistent depth, name one free model that fits, such as `google/gemma-4-31b-it:free` (reads screenshots) or `nvidia/nemotron-3-ultra-550b-a55b:free`. Free model names change often; the [OpenRouter model list](https://openrouter.ai/models?q=free) shows the current ones. Only free models are accepted. Use Ollama to keep everything on this computer. What each provider receives is in [optional local AI](docs/adr/0008-local-ai.md). Without a provider, no brief is written and nothing leaves your computer. The brief is a model's interpretation: the measured tokens win wherever they differ.

### MCP server

Every finished design also has an MCP server at `<link>/mcp` (the design file link with `mcp` in place of `DESIGN.md`). The design page copies the link and a ready `claude mcp add` command. Where DESIGN.md is one file to read whole, the server lets an agent ask for only what it needs: the overview with the philosophy, `get_design_brief` for the in-depth brief or one part of it, tokens as CSS, a Tailwind v4 theme or JSON, a section, one component's recipes, a reference screenshot as an image, the saved website text and rebuilt motion when they exist, and `check_css`, which lists colors, fonts, type sizes, radii and spacing in the CSS it wrote that are not part of the design. `check_css` and the measurements are deterministic.

With a model configured, `ask_design` and `plan_screen` also let the agent ask the model about the design; they receive the whole design file, brief included. Like the other links, the random address is the only permission, and requests from a web page of another origin are refused.

**Who can reach it.** The MCP link needs no login: the random id in the address is the permission, so a coding agent can use it without a browser session. The API listens on `127.0.0.1` only, so in local mode just programs on your computer can connect, such as Claude Code or Cursor, which pass the results to their model. A hosted chat that runs in the cloud cannot reach it. Anyone who has the link can read that design, so do not share it, and do not expose the API to a network without adding real authorization first. The server also refuses requests from other web origins and, through the `Host` check, DNS-rebinding attempts, and it allows 20 AI tool calls a minute across all designs.

**Try it.**

1. Run `bun run dev:local`, log in and scan a site.
2. Copy the design's MCP link from its page. It looks like `http://127.0.0.1:4000/api/v1/dna/<id>/mcp`.
3. Connect an agent: `claude mcp add --transport http stylenome <link>`, then ask it to call `get_design_overview` and `get_tokens`.
4. Or inspect the tools without a model: `npx @modelcontextprotocol/inspector`, choose "Streamable HTTP" and paste the link.
5. `bun run test` runs `tests/security/mcp.test.ts`, which connects a real MCP client.

`ask_design` and `plan_screen` appear only when `STYLENOME_AI_PROVIDER` is set.

The dashboard keeps a scan history and a library of saved designs. A mashup takes color, typography, spacing, shape, components, motion, responsive behavior and voice from different scans, with an optional accent color or hue shift.

Screens behind a login are not read. Only GET requests leave the scanned page, so sites that load content another way may be incomplete. Scan sites you are allowed to analyze, and give your own product its own name, copy, logo and imagery.

## Animations, transitions and interactions

```sh
bun run build:cli
node apps/cli/dist/index.js motion https://example.com --out ./motion
```

Chromium loads the page, scrolls it, hovers and tabs through its controls and presses buttons, tabs and disclosures. CSS animations, CSS transitions, Web Animations and script-driven style changes are recorded under the action that caused them. The output folder holds `replay.html` (plays every animation on a stand-in, with speed and theme controls), `motion.css`, `motion.js` (scroll reveals and click states, no dependencies), `motion.json` and `MOTION.md`. `--pages` reads up to five pages.

In the dashboard, keep "Also rebuild animations and interactions" checked. The design page then links to the replay and the files. This reads the first page only.

The result is a reconstruction, not the site's source code. Not included: drawing inside canvas or WebGL, Lottie artwork, scroll-linked animations, mobile-only menus, gestures, and anything behind a link or form. A large page is cut off at 40 animations per action and 120 in total, and the notes say how many were left out.

The animation model follows [Reanimate](https://github.com/reanimate/reanimate): an animation is a duration and a function of time, combined in sequence or in parallel. It is rewritten in TypeScript in `packages/motion`.

## Themes

The palette button in the header opens the themes: light, dark and 30 presets, a two-color custom editor, saved palettes, JSON import and export, and a choice of switch effect and speed. Text colors are adjusted to stay readable on any background. Effects are skipped when the system asks for reduced motion.

## Run locally

Use Node.js 24 LTS, Bun 1.4.5, and Docker Compose or a local PostgreSQL instance. Install Chromium through Playwright. Use a regular OS user with Chromium sandbox support.

```sh
bun install
bun run setup
bun run playwright install chromium
bun run infra:up
bun run build:services
bun run db:migrate
bun run dev
```

Development Compose publishes PostgreSQL on `127.0.0.1:55433` to avoid conflicts with local PostgreSQL installations. If you already have an .env file using the previous Compose port, change the port in DATABASE_URL from 5432 to 55433 and rerun the infrastructure and migration commands above. Setup preserves existing .env files.

The landing page is available on [port 3000](http://127.0.0.1:3000). The API provides [readiness](http://127.0.0.1:4000/ready) and [OpenAPI JSON](http://127.0.0.1:4000/api/v1/openapi.json). The interactive report uses a static selection of colors and type from the bundled fixture. Select a swatch, font or size to inspect its CSS and copy the value. Export CSS downloads the color variables. For development without Compose, set `DATABASE_URL` in `.env` and run the same migration against that database.

To start just the landing page after installing dependencies, run `bun run turbo run dev --filter=@stylenome/web`. This builds the shared packages first. The sample requires no API or database.

## Run a fixture scan without PostgreSQL

```sh
bun run build:cli
node apps/cli/dist/index.js doctor
node apps/cli/dist/index.js scan --out ./data
node apps/cli/dist/index.js export <artifact-key> --from ./data
```

The scan prints artifact keys and SHA-256 hashes. Supply a JSON or CSS artifact key to the export command. To use the API, create a project for `https://stylenome.test/`, send a single-page scan request, and poll the scan ID for status and artifact references. [API examples](docs/api/foundation.md)

## Self-host

Run `bun install` and retain the generated lockfile before building the containers. Copy `.env.example` to `.env` or use `bun run setup`. Configure `POSTGRES_PASSWORD` using URL-safe characters and run `docker compose up -d --build`. The migration service runs before the API. The stack uses separate persistent database and artifact volumes and binds the web and API ports to loopback. See the [deployment guide](docs/deployment/local-compose.md) for sandbox support and operational details.

## Repository

| Area                    | Responsibility                                                      |
| ----------------------- | ------------------------------------------------------------------- |
| `apps/web`              | Astro landing page and interactive fixture report                   |
| `apps/api`              | Fastify project and scan endpoints, request validation, and OpenAPI |
| `apps/worker`           | PostgreSQL-backed fixture execution                                 |
| `apps/cli`              | Standalone fixture analysis, website scraping, artifacts            |
| `packages/`             | Contracts, deterministic engines, and infrastructure adapters       |
| `infrastructure/`       | Docker build stages                                                 |
| `tests/`, `benchmarks/` | Controlled verification and fixture timing                          |

Local mode scans public pages and websites. The CLI `scrape` command crawls public websites; its `scan` command and the PostgreSQL-backed worker accept the fixture URL only. Public scans through the worker, semantic tokens, component inference, authenticated deployment, and optional AI integrations are tracked in the [roadmap](ROADMAP.md). Read the [architecture](ARCHITECTURE.md), [repository map](docs/architecture/repository-map.md), and [security model](SECURITY.md) before extending the system.

[Contributing](CONTRIBUTING.md) · [Apache-2.0 license](LICENSE)

## Private VPS and performance

See [deployment and rollback](docs/deployment/pipeline.md) for the Nginx gateway, persistent operator account, optional landing preview, and Rust/Wasm build.
