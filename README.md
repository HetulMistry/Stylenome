<div align="center">

  <a href="https://github.com/HetulMistry/Stylenome">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg" />
      <img alt="Stylenome logo" src="docs/assets/logo-light.svg" width="64" height="64" />
    </picture>
  </a>

  <h1>Stylenome</h1>

  <p>
    <strong>Extract a website's design DNA.</strong><br />
    Derive reusable brand kits, design tokens, full-site text, and rebuilt motion locally inside isolated Chromium.
  </p>

  <p>
    <a href="LICENSE">
      <img alt="Apache-2.0 License" src="https://img.shields.io/badge/license-Apache--2.0-161618?style=flat-square" />
    </a>
    <img alt="Node.js 24 LTS" src="https://img.shields.io/badge/node-24%20LTS-253fbd?style=flat-square&logo=node.js&logoColor=white" />
    <img alt="Bun 1.4.5" src="https://img.shields.io/badge/bun-1.4.5-161618?style=flat-square&logo=bun&logoColor=white" />
    <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-253fbd?style=flat-square&logo=typescript&logoColor=white" />
  </p>

  <p>
    <a href="#try-it-without-a-database">Quick Start</a> ·
    <a href="#all-text-of-a-whole-website">Full-Site Text</a> ·
    <a href="#design-dna-of-a-whole-website">Design DNA</a> ·
    <a href="#mcp-server">MCP Server</a> ·
    <a href="#animations-transitions-and-interactions">Motion</a> ·
    <a href="#self-host">Self-Host</a> ·
    <a href="#repository">Repository</a>
  </p>

  <br />

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg" />
    <img alt="Stylenome design DNA spectrum illustration showing extracted typography, color, motion, and spacing tokens" src="docs/assets/hero-light.svg" width="100%" />
  </picture>

</div>

<br />

Stylenome is an open-source, self-hostable foundation for deriving reusable brand kits and design systems from websites. The current scan runs the bundled design fixture in Chromium and produces evidence-backed color and typography observations, JSON and CSS exports, and a screenshot. It uses the same extraction pipeline from the CLI and the PostgreSQL-backed worker.

<br />

## What Stylenome extracts

<table>
  <tr>
    <td width="33.33%" valign="top">
      <strong>Design DNA</strong><br />
      <sub><code>DESIGN.md</code> · <code>CLAUDE.md</code> · <code>AGENTS.md</code></sub>
      <p>Crawls public pages and checks the first four at desktop, tablet, and mobile widths to produce color roles, type scales, spacing, shape, component recipes, interaction states, and reference screenshots.</p>
    </td>
    <td width="33.33%" valign="top">
      <strong>Full-site text</strong><br />
      <sub><code>CONTENT.md</code> · <code>report.json</code></sub>
      <p>Follows sitemaps and same-site links up to 500 pages (5,000 with <code>--max-pages</code>), saving combined text, per-page Markdown, server HTML, and rendered HTML.</p>
    </td>
    <td width="33.33%" valign="top">
      <strong>Rebuilt motion</strong><br />
      <sub><code>replay.html</code> · <code>motion.css</code> · <code>motion.js</code></sub>
      <p>Records CSS animations, transitions, Web Animations, and script-driven style changes during scroll, hover, focus, and click interactions with zero-dependency output.</p>
    </td>
  </tr>
  <tr>
    <td width="33.33%" valign="top">
      <strong>Per-design MCP server</strong><br />
      <sub><code>/api/v1/share/&lt;token&gt;/mcp</code></sub>
      <p>Lets coding agents pull overviews, design briefs, CSS/Tailwind v4/JSON tokens, component recipes, screenshots, and deterministic <code>check_css</code> validation.</p>
    </td>
    <td width="33.33%" valign="top">
      <strong>Deterministic &amp; local-first</strong><br />
      <sub><code>SHA-256</code> · Chromium sandbox</sub>
      <p>Measurements are deterministic, traceable to source observations, and generated without mandatory cloud APIs, commercial services, or telemetry.</p>
    </td>
    <td width="33.33%" valign="top">
      <strong>AI design DNA and briefs</strong><br />
      <sub>Ollama · OpenRouter free tier</sub>
      <p>Configure a local or free model to build design DNA, choose component recipes and motion defaults, and generate a five-part design brief.</p>
    </td>
  </tr>
</table>

## Choose your workflow

<table>
  <tr>
    <td width="33.33%" valign="top">
      <strong>Local mode (no DB)</strong>
      <p><code>bun run dev:local</code></p>
      <p>Web app, scan studio, dashboard, accounts, library, and mashups with local file persistence under <code>STORAGE_ROOT</code>.</p>
      <a href="#try-it-without-a-database">Setup guide →</a>
    </td>
    <td width="33.33%" valign="top">
      <strong>Standalone CLI</strong>
      <p><code>node apps/cli/dist/index.js</code></p>
      <p>Run offline fixture scans, full-site text scrapes, and motion reconstructions directly from your terminal.</p>
      <a href="#all-text-of-a-whole-website">CLI commands →</a>
    </td>
    <td width="33.33%" valign="top">
      <strong>Self-hosted stack</strong>
      <p><code>docker compose up -d --build</code></p>
      <p>Full API, PostgreSQL queue, isolated worker, migrations, and loopback-bound web gateway.</p>
      <a href="#run-locally">Full stack guide →</a>
    </td>
  </tr>
</table>

---

## Try it without a database

Use Node.js 24 LTS and Bun 1.4.5. Bun manages the existing workspaces and runs the Astro web app. Node runs the API, worker and CLI. When switching from pnpm, start with a clean checkout or remove the old root and workspace `node_modules` directories before installing. Use the committed `bun.lock` for frozen CI and Docker installs.

The web app reads `PUBLIC_STYLENOME_API_URL` at build time and defaults to `http://127.0.0.1:4000`. Local builds also accept the previous `NEXT_PUBLIC_STYLENOME_API_URL`. Builds stay out of search engines unless `PUBLIC_STYLENOME_SITE_URL` is set, as described in [search engines](docs/seo.md).

```sh
bun install
bun run playwright install chromium
bun run dev:local
```

After signing in, [Home](http://127.0.0.1:3000/app) shows your first steps and recent designs. Select the sidebar logo to return there. Open **Palettes** to copy a color from a scan or mashup.

On desktop, drag the sidebar edge to resize it. Double-click to collapse or reopen it. Shift-double-click restores the default width. With the handle focused, use the arrow keys to resize, Enter to toggle and Home to reset. The browser remembers your layout.

To save a page for later, open [Bookmarks](http://127.0.0.1:3000/dashboard?tab=bookmarks) in the local dashboard. Paste a URL and choose **Bookmark page**. Only the address and save metadata are stored. Stylenome never visits the page during bookmarking. Each account can keep up to 1,000 distinct links, including query strings and fragments. Select **Delete** twice to remove one.

Open [Scan a website](http://127.0.0.1:3000/scan), enter a public page, and read its colors, typography, and screenshot. JSON and CSS exports are in the report. Local mode keeps transient projects and scan jobs in memory. Accounts, saved dashboard entries and artifacts persist under `STORAGE_ROOT` (default `./data`). Back up this directory before changing storage settings.

For existing local accounts, run only `bun run dev:local` and open [Log in](http://127.0.0.1:3000/login). The default development server redirects `localhost:3000` to this origin for cookie and origin checks. Stop `bun run dev` first because it uses the same ports and a separate operator account directory.

Accounts are stored in `STORAGE_ROOT/accounts.json` with salted password hashes, and saved designs in `STORAGE_ROOT/library` (see [storage](docs/adr/0011-storage.md)). JWT sessions survive restarts for up to seven days. Logout revokes the current token. Protect `STORAGE_ROOT/sessions.json` like a password because it contains the signing key. Outside `NODE_ENV=production`, local mode creates the test account `test@stylenome.local` and shows it on the login page. Set `STYLENOME_DEV_LOGIN=false` to turn that off.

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

With `bun run dev:local` running, open [Log in](http://127.0.0.1:3000/login) and sign in or create an account. Choose **New scan** in the dashboard and enter a website address.

Stylenome reads robots.txt and the sitemap, follows the site's own links, and tries a few conventional paths such as `/pricing` and `/login`. New scans default to All pages, following public same-site links including pagination and hash routes. Chromium checks the first four pages at desktop, tablet and mobile widths, then samples desktop elements with a decreasing budget after page 30. Choosing **Scan website** opens a live indexing page. You can close the tab and reopen the job from **Scan history**. The local API processes one job at a time and must stay running. Restarting the API interrupts unfinished jobs. When indexing finishes, the same page shows the design.

All pages allows up to 5,000 pages, four hours, 4 GiB of transfer and 200,000 connections for the design pass. The optional text pass runs separately with the same limits. Smaller design scans retain their 15-minute budget. Discovery is limited to 200 sitemap files and 5,000 distinct links per captured viewport. Coverage can be incomplete on large, blocked or unlinked sites. Saved scans retain their original page limits on rescan. The result is a design file with the inferred design philosophy and UX principles, color roles, type scales, spacing, shape, component recipes, interaction states, responsive behavior, motion, content voice, accessibility notes, page patterns and reference screenshots. Browser measurements are deterministic. With AI enabled, the model builds the design system from these measurements before the scan completes.

Only the account that made a design can open it, its screenshots and its downloads (`DESIGN.md`, `CLAUDE.md` or `AGENTS.md`). To let a coding agent on the same computer read it, select **Create share link** on the design page and give the agent that link, for example: "Read the design file at <link> and build me an app in this design." The link points at your machine, so hosted assistants cannot open it. Attach the downloaded file there instead. Anyone who can reach the API and has the share link can read that design and its screenshots, including after a rescan, until you select **Revoke links**. Links copied from earlier versions (`/api/v1/dna/<id>/…`) no longer work without your login, so create a share link and reconnect your tools.

### AI design DNA

With a provider configured below, run `bun run dev:local` and start a website scan or rescan an existing design. Before saving, Stylenome sends sampled browser observations and up to three screenshots to the provider. The model constructs the identity, principles and usage rules across color, typography, spacing, shape, components, motion, responsive behavior, voice, accessibility, themes, variables and page structure. It selects primary component variants and motion defaults from measured alternatives and names semantic CSS aliases (`--dna-*`). The versioned `construction` field in `dna.json` includes the provider configuration ID, vision usage, decisions, evidence keys and model-reported confidence.

Invalid decisions are retried once. If the model fails or cannot be reached, the scan still finishes with the measured design, and **Limits of this file** in DESIGN.md says that the AI step was skipped. With AI disabled, scans use measured values and rule-based principles. Existing results stay unchanged until rescanned. Run `bun run test:unit` to verify construction with a fixture model.

### In-depth design brief

After DNA construction, each successful AI scan queues a **design brief** in five parts: the design philosophy; information architecture and navigation; visual language and layout; interaction, content and experience; and how to apply the design to new screens. Each part is one request, so none is cut short, and the model sees the measurements, up to 20,000 characters of the saved website text and up to three screenshots. The brief is saved with the design as `brief.json`, added to DESIGN.md, CLAUDE.md and AGENTS.md as "In-depth design brief", and shown on the design page, where "Rewrite the brief" runs it again. Scans stay usable while it is being written. A free model can need several minutes, and a part that fails is named and skipped.

<table>
  <tr>
    <td width="20%" valign="top"><strong>01</strong><br />Design philosophy</td>
    <td width="20%" valign="top"><strong>02</strong><br />Information architecture &amp; navigation</td>
    <td width="20%" valign="top"><strong>03</strong><br />Visual language &amp; layout</td>
    <td width="20%" valign="top"><strong>04</strong><br />Interaction, content &amp; experience</td>
    <td width="20%" valign="top"><strong>05</strong><br />Applying to new screens</td>
  </tr>
</table>

Turn it on in `.env` and restart the API:

```sh
STYLENOME_AI_PROVIDER=openrouter
STYLENOME_AI_API_KEY=<your OpenRouter key>
STYLENOME_AI_MODEL=openrouter/free
```

`openrouter/free` lets OpenRouter pick whichever free model is available, and quality varies with that choice. For more consistent depth, name one free model that fits, such as `google/gemma-4-31b-it:free` (reads screenshots) or `nvidia/nemotron-3-ultra-550b-a55b:free`. Free model names change often; the [OpenRouter model list](https://openrouter.ai/models?q=free) shows the current ones. Only free models are accepted. Stylenome calls OpenRouter through its [official SDK](https://openrouter.ai/docs/sdks/typescript).

To route between several services, use [OmniRoute](https://github.com/cheaper-inference/OmniRoute), a self-hosted router that needs no cloud account. The [OmniRoute guide](docs/omniroute.md) covers starting it safely, opening its dashboard, and changing or resetting its password. Once a service is connected there, set:

```sh
STYLENOME_AI_PROVIDER=omniroute
STYLENOME_AI_API_KEY=
STYLENOME_AI_MODEL=auto
```

OmniRoute runs on this computer but passes prompts on to the services you connected. The free-model rule does not apply to it, so set its route and budget in its dashboard.

Use Ollama to keep everything on this computer. What each provider receives is in [optional local AI](docs/adr/0008-local-ai.md). Without a provider, no scan data is sent to an AI service. The brief is a model's interpretation: the measured tokens win wherever they differ.

### MCP server

Every shared design also has an MCP server at its share link, with `mcp` in place of `DESIGN.md`. The design page copies the link and a ready `claude mcp add` command. Where DESIGN.md is one file to read whole, the server lets an agent ask for only what it needs: the overview with the philosophy, `get_design_brief` for the in-depth brief or one part of it, tokens as CSS, a Tailwind v4 theme or JSON, a section, one component's recipes and states as CSS, a reference screenshot as an image (a tall page comes in parts that a model can read), the saved website text and rebuilt motion when they exist, and `check_css`, which lists colors, fonts, type sizes, radii and spacing in the CSS it wrote that are not part of the design, with the closest token. `check_css` and the measurements are deterministic.

With a model configured, `ask_design` and `plan_screen` also let the agent ask the model about the design; they receive the whole design file, brief included. Like the rest of the share link, the random address is the only permission, and requests from a web page of another origin are refused.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Deterministic tools</strong>
      <p>Always available without an AI provider: <code>get_design_overview</code>, <code>get_design_brief</code>, <code>get_tokens</code> (CSS, Tailwind v4, JSON), section &amp; component recipe reads, reference screenshots, saved website text, rebuilt motion, and <code>check_css</code>.</p>
    </td>
    <td width="50%" valign="top">
      <strong>Optional AI tools</strong>
      <p>Appear only when <code>STYLENOME_AI_PROVIDER</code> is set: <code>ask_design</code> and <code>plan_screen</code>. Rate-limited to 20 AI tool calls per minute across all designs.</p>
    </td>
  </tr>
</table>

**Who can reach it.** The MCP link needs no login: the random token in the address is the permission, so a coding agent can use it without a browser session. It exists only after you create a share link, and stops working when you revoke it. The API listens on `127.0.0.1` only, so in local mode just programs on your computer can connect, such as Claude Code or Cursor, which pass the results to their model. A hosted chat that runs in the cloud cannot reach it. Anyone who has the link can read that design, so do not share it, and do not expose the API to a network without adding real authorization first. The server also refuses requests from other web origins and, through the `Host` check, DNS-rebinding attempts, and it allows 20 AI tool calls a minute across all designs.

**Try it.**

1. Run `bun run dev:local`, log in and scan a site.
2. Create a share link on the design page and copy its MCP link. It looks like `http://127.0.0.1:4000/api/v1/share/<token>/mcp`.
3. Connect an agent: `claude mcp add --transport http stylenome <link>`, then ask it to call `get_design_overview` and `get_tokens`.
4. Or inspect the tools without a model: `npx @modelcontextprotocol/inspector`, choose "Streamable HTTP" and paste the link.
5. `bun run test` runs `tests/security/mcp.test.ts`, which connects a real MCP client.

`ask_design` and `plan_screen` appear only when `STYLENOME_AI_PROVIDER` is set.

The dashboard keeps a scan history and a library of saved designs. A mashup takes color, typography, spacing, shape, components, motion, responsive behavior and voice from different scans, with optional accent, hue, radius, spacing and motion overrides.

Select at least two indexed websites in **Scan history** or **Library** and choose **Mash up selected**. In **Mashup**, expand **Choose indexed websites** to search and start a new draft with a different selection. Only selected designs feed previews, source menus and suggestions. Starting a new draft replaces unsaved edits.

In all three lists, click a checkbox and Shift-click another to check or uncheck the range between them. Shift-click again to adjust the endpoint. **Select all** adds every eligible item matching the current filter. **Deselect all** clears the entire selection, including hidden items.

Open **Dashboard → Mashup** with two finished designs. The editor asks for five design directions in one AI request. The first fills the controls. Choose another card to compare it with your draft before applying it. Missing or duplicate options are replaced with labeled presets. Manual changes take priority while it loads. Use **Preview edit** with a prompt such as `Keep the colors, set the gap to 12px and remove motion`, or **Suggest 5 designs** for a fresh set with or without a prompt. Compact design tokens load once so sliders, colors and source changes render locally as you edit. Compare, apply or discard before choosing **Create mashup**. Only creation saves a new design. The sample uses extracted tokens and available local fonts. It does not replay the source websites.

The model receives the current draft with numeric source indices and compact design summaries for up to 20 designs (current choices first, then library order). Requests with a prompt also include the instruction and candidate names. No screenshots, page text or account IDs are needed. Use a local provider for private inference. With AI disabled or unavailable, all source menus, overrides, preview and saving remain available.

Screens behind a login are not read. Only GET requests leave the scanned page, so sites that load content another way may be incomplete. Scan sites you are allowed to analyze, and give your own product its own name, copy, logo and imagery.

### Compare scans

Open a finished website scan and choose an earlier one under **Token drift**. A rescan keeps the result it replaces, so **Before the last rescan** shows what changed on the website since then. You can also choose any other scan in your library.

Each changed token is listed with its value before and after, how many elements used it, and the components and CSS variables that carry it. Screenshots of the same page and width are shown side by side. A token counts as drifted when its role was added or removed, or when it moved past a fixed limit: a color distance of 2 on a scale where black to white is 100, 1 px for sizes, 50 for font weight, 0.05 for line height and 0.2 px for letter spacing. Values without a role, such as an extra color or an unnamed spacing step, and changes below the limit are listed as smaller differences. The comparison uses no AI and gives the same result every time. It says so when the two scans read different websites or a different number of pages. Only the last replaced result is kept.

## Brand kit, design tokens and component variants

Open a completed website scan and select **Download brand kit** beside the save button. The same action appears when you right-click a saved website, a scan history row or the design page. Older scans provide tokens, the manifest and a saved screenshot when available. Rescan to add individual images.

Open a completed design in the dashboard. **Design tokens** offers DTCG JSON and CSS custom properties with matching names (for example, `space.gap` and `--space-gap`). Saved designs and mashups can export tokens immediately. Rescan older sites to collect assets and responsive evidence.

**Brand kit ZIP** contains both token files, a versioned `manifest.json` with page and asset sources, and rendered PNG crops. The first four pages contribute up to 40 references, with 16 capture attempts and an 8 MiB image budget. Embedded logos can have only a page URL. A null file means no copy was available. Images include their rendered background. Check usage rights before reuse.

Expand a component under **Component variants** to compare the eight most frequent style and state combinations per kind at 1440, 768 and 390 px. Counts are independent at each width. State declarations come from matching simple selectors in accessible stylesheets under active media queries. They describe CSS rules, not simulated events or the final cascade. Cross-origin stylesheets and complex selectors may be absent.

Owner-only downloads use `GET /api/v1/library/{id}/{tokens.json|tokens.css|brand-kit.zip}`. Verify with `bun run test`, `bun run test:integration` and `bun run test:e2e tests/e2e/design-exports.spec.ts` after building.

## Theme comparison

Run a website scan in the dashboard and open its saved design. In **Themes**, choose a desktop page and a theme to compare with the default. Split swatches show the default on the left. Expand the rows for computed styles, CSS variables, switch transitions, animation frames and changes under reduced motion. The design Markdown includes a summary. Older designs remain readable and need a rescan to collect theme evidence.

Stylenome checks the first four pages at desktop width. It tests system light and dark preferences and up to 12 named CSS switches per page on `html` or `body`, including `.dark`, `.theme-ocean` and `[data-theme="ocean"]`. Only alternatives that change sampled evidence appear. The scanner applies selectors directly without clicking controls. Script-only themes, nested scopes, very short effects and changes outside the sample can be missed. The separate motion scan records interactions.

## Animations, transitions and interactions

```sh
bun run build:cli
node apps/cli/dist/index.js motion https://example.com --out ./motion
```

Chromium loads the page, scrolls it, hovers and tabs through its controls and presses buttons, tabs and disclosures. CSS animations, CSS transitions, Web Animations and script-driven style changes are recorded under the action that caused them. The output folder holds `replay.html` (plays every animation on a stand-in, with speed and theme controls), `motion.css`, `motion.js` (scroll reveals and click states, no dependencies), `motion.json` and `MOTION.md`. `--pages` reads up to five pages.

<table>
  <tr>
    <td width="20%" valign="top"><code>replay.html</code><br /><sub>Interactive stand-in with speed &amp; theme controls</sub></td>
    <td width="20%" valign="top"><code>motion.css</code><br /><sub>Reconstructed animations &amp; transitions</sub></td>
    <td width="20%" valign="top"><code>motion.js</code><br /><sub>Scroll reveals &amp; click states, zero deps</sub></td>
    <td width="20%" valign="top"><code>motion.json</code><br /><sub>Structured capture record</sub></td>
    <td width="20%" valign="top"><code>MOTION.md</code><br /><sub>Readable motion reference</sub></td>
  </tr>
</table>

In the dashboard, keep "Also rebuild animations and interactions" checked. Choose **Preview animations** on the design page to open the isolated replay, or download `replay.html` to use offline. New replays include **Replay** and **View CSS** for each captured effect. Select the code to copy the rule and follow the class instructions. Scroll and click triggers use the downloadable `motion.js`. The replay uses sample elements and first-page measurements. Older exports keep their original controls.

In **Sequences**, choose a captured action. Use the trigger to hover, focus, or toggle a state. **From start** plays the entry, **Exit** plays a recorded return, and the timeline lets you pause and inspect overlapping keyframes. Scroll over a scroll-linked preview to scrub its normalized range. The timing rows show effects on the same clock. Sample elements approximate the layout. A loop contributes one cycle to the timeline length.

To reuse a sequence, load `motion.js` and supply the parsed version 2 `motion.json` report and your own elements in the order listed in `MOTION.md`. The player uses the browser's Web Animations API.

```js
const entry = window.StylenomeSequence(report, 0, [panel, title, icon]);
entry.play();
// Pause and inspect a point in milliseconds.
entry.pause();
entry.seek(250);
// Call entry.dispose() when the component unmounts.
```

Capture is bounded to 40 distinct effects per trigger, 120 total, 80 occurrences per phase and 480 overall. The recorder samples inline style changes and reads CSS and Web Animations keyframes. Late script updates can fall outside the observation window. Scroll-linked timing is normalized to one second. Source scroll ranges, canvas and WebGL drawings, Lottie artwork, mobile gestures and content behind links or forms are outside capture. Existing saved replays keep their original format.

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
| `tests/`, `benchmarks/` | Controlled verification and [benchmarks](docs/performance.md)       |

Local mode scans public pages and websites. The CLI `scrape` command crawls public websites; its `scan` command and the PostgreSQL-backed worker accept the fixture URL only. Public scans through the worker, semantic tokens, component inference, authenticated deployment, and optional AI integrations are tracked in the [roadmap](ROADMAP.md). Read the [architecture](ARCHITECTURE.md), [repository map](docs/architecture/repository-map.md), and [security model](SECURITY.md) before extending the system.

## Private VPS and performance

See [deployment and rollback](docs/deployment/pipeline.md) for the Nginx gateway, persistent operator account, optional landing preview, and Rust/Wasm build.

---

<table>
  <tr>
    <td width="25%" align="center"><a href="ARCHITECTURE.md">Architecture</a></td>
    <td width="25%" align="center"><a href="docs/architecture/repository-map.md">Repository map</a></td>
    <td width="25%" align="center"><a href="SECURITY.md">Security model</a></td>
    <td width="25%" align="center"><a href="ROADMAP.md">Roadmap</a></td>
  </tr>
  <tr>
    <td width="25%" align="center"><a href="docs/adr/README.md">ADRs</a></td>
    <td width="25%" align="center"><a href="docs/api/foundation.md">API examples</a></td>
    <td width="25%" align="center"><a href="docs/deployment/local-compose.md">Docker Compose</a></td>
    <td width="25%" align="center"><a href="CONTRIBUTING.md">Contributing</a></td>
  </tr>
</table>

<br />

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg" />
    <img alt="Stylenome" src="docs/assets/logo-light.svg" width="24" height="24" />
  </picture>
  <p>
    <sub><a href="CONTRIBUTING.md">Contributing</a> · <a href="LICENSE">Apache-2.0 license</a></sub>
  </p>
</div>
