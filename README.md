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
    Turn colors, typography, spacing and motion into a reusable brand kit with local, sandboxed Chromium.
  </p>

  <p>
    <a href="LICENSE"><img alt="Apache-2.0 License" src="https://img.shields.io/badge/license-Apache--2.0-2964ff?style=flat-square&labelColor=2a2e39" /></a>
    <img alt="Node.js 24 LTS" src="https://img.shields.io/badge/node-24%20LTS-913aff?style=flat-square&logo=node.js&logoColor=white&labelColor=2a2e39" />
    <img alt="Bun 1.4.5" src="https://img.shields.io/badge/bun-1.4.5-d833cf?style=flat-square&logo=bun&logoColor=white&labelColor=2a2e39" />
    <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-e5325b?style=flat-square&logo=typescript&logoColor=white&labelColor=2a2e39" />
    <a href="https://m8ven.ai/mcp/hetulmistry-stylenome-tkg6ek?s=readme"><img alt="M8ven score" src="https://img.shields.io/badge/dynamic/xml?url=https%3A%2F%2Fm8ven.ai%2Fbadge%2Fmcp%2Fhetulmistry-stylenome-tkg6ek&query=substring-before%28substring-after%28%2F%2A%2F%40aria-label%2C%27%3A%20%27%29%2C%27%20%C2%B7%27%29&label=M8ven&color=ff6034&style=flat-square&labelColor=2a2e39" /></a>
    <a href="https://www.skillsdirectory.com/skills/hetulmistry-stylenome"><img alt="Skills Directory security grade" src="https://img.shields.io/badge/dynamic/xml?url=https%3A%2F%2Fwww.skillsdirectory.com%2Fapi%2Fskills%2Fhetulmistry-stylenome%2Fbadge&query=substring-after%28%2F%2A%2F%40aria-label%2C%27Grade%20%27%29&label=Skills%20Directory&color=ffad28&style=flat-square&labelColor=2a2e39" /></a>
  </p>

  <p>
    <a href="#quick-start">Quick start</a> ·
    <a href="#explore-a-design">Design guide</a> ·
    <a href="#work-with-saved-designs">Saved designs</a> ·
    <a href="#cli">CLI</a> ·
    <a href="#mcp-server">MCP</a> ·
    <a href="#optional-ai">Optional AI</a> ·
    <a href="#self-host">Self-host</a> ·
    <a href="docs/github-packages.md">Packages</a> ·
    <a href="#repository">Repository</a>
  </p>

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg" />
    <img alt="Stylenome design DNA spectrum illustration showing extracted typography, color, motion, and spacing tokens" src="docs/assets/hero-light.svg" width="100%" />
  </picture>

</div>

Stylenome is free, open source and self-hostable. Scan a public website, inspect the measurements behind its design, and take the results into your next project. No AI provider, cloud account or telemetry is required.

| What you need                      | What you get                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [Design DNA](#explore-a-design)    | `DESIGN.md`, `CLAUDE.md` and `AGENTS.md` with design rules, component recipes and supporting evidence |
| [Brand kit](#brand-kit-and-tokens) | DTCG JSON, CSS custom properties, image crops and a source manifest                                   |
| [Website text](#full-site-text)    | `CONTENT.md`, per-page Markdown and HTML, and a coverage report                                       |
| [Motion](#motion-replay)           | An offline replay with reusable CSS and JavaScript                                                    |
| [Coding agent access](#mcp-server) | A per-design MCP server with token lookup, screenshots and CSS checks                                 |

## Contributors

<a href="https://github.com/HetulMistry/Stylenome/graphs/contributors"><img alt="Profile pictures of the people who contribute to Stylenome" src="https://raw.githubusercontent.com/HetulMistry/Stylenome/contributors/contributors.svg" /></a>

<a name="try-it-without-a-database"></a>

## Quick start

Use **Node.js 24 LTS** and **Bun 1.4.5**. From the repository root, start the local dashboard without a database.

```sh
bun install
bun run playwright install chromium
bun run dev:local
```

1. [Sign in or create an account](http://127.0.0.1:3000/login). In development, the login page also shows a test account.
2. A new account opens with a short introduction that ends in a first scan. You can skip it. Then choose **New scan** in the dashboard and enter a public website you have permission to analyze. Leave the text and motion options checked to capture both.
3. Select **Scan website**. Keep the API running. You can close the tab and return through **Scan history**.
4. Open the finished design to inspect the evidence, download a brand kit or export a design file.

> [!TIP]
> Just want to inspect one page? Sign in and open [Scan a website](http://127.0.0.1:3000/scan) for colors, typography, a screenshot and JSON or CSS exports. For a fully offline example, run the [CLI fixture scan](#cli).

**Coming back?** Run `bun run dev:local` and [log in](http://127.0.0.1:3000/login). Stop `bun run dev` first. It uses the same ports and a separate operator account directory.

Local mode keeps transient projects and scan jobs in memory. Accounts, saved dashboard entries and artifacts persist under `STORAGE_ROOT` (default `./data`). Back up this directory before changing storage settings. To keep them in PostgreSQL and MongoDB instead, see [database storage](docs/adr/0016-databases.md).

<details>
<summary><strong>Development settings, account files and session security</strong></summary>

Select the shield beside **Log out** in the dashboard to open **Active sessions**. Check the sign-in and expiry times, end another session, or choose **Log out everywhere**. This includes your current browser. To stop access through a shared design link, revoke that link separately. See the [session API](docs/api/foundation.md#accounts).

Accounts work without email. To log in with a one-time link instead of a password, [connect Resend](docs/email.md). To add Google and GitHub buttons, [connect Clerk](docs/social-login.md). With those, the owner of a server can also turn on an [admin panel](docs/admin.md) with statistics, user management, scan controls and a log of every action. **Delete account** in the same dialog removes an account with everything it saved.

The development server redirects `localhost:3000` to `127.0.0.1:3000` for cookie and origin checks.

Bun manages the workspaces and runs Astro. Node runs the API, worker and CLI. When switching from pnpm, start with a clean checkout or remove old root and workspace `node_modules` directories before installing. CI and Docker use the committed `bun.lock` for frozen installs.

The web app reads `PUBLIC_STYLENOME_API_URL` at build time and defaults to `http://127.0.0.1:4000`. Local builds also accept the previous `NEXT_PUBLIC_STYLENOME_API_URL`. Builds stay out of search engines unless `PUBLIC_STYLENOME_SITE_URL` is set, as described in [search engines](docs/seo.md).

Accounts are stored in `STORAGE_ROOT/accounts.json` with salted password hashes, and saved designs in `STORAGE_ROOT/library` (see [storage](docs/adr/0011-storage.md)). JWT sessions survive restarts for up to seven days. Logout revokes the current token. Protect `STORAGE_ROOT/sessions.json` like a password because it contains the signing key. Outside `NODE_ENV=production`, local mode creates the test account `test@stylenome.local` and shows it on the login page. Set `STYLENOME_DEV_LOGIN=false` to turn that off.

</details>

### Around the dashboard

After signing in, [Home](http://127.0.0.1:3000/app) shows your first steps and recent designs. Select **Home** to return there. In the collapsed sidebar, select the Stylenome logo to expand it. Open **Palettes** to copy a color from a scan or mashup.

| Action               | How it works                                                                                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save a link          | Open [Bookmarks](http://127.0.0.1:3000/dashboard?tab=bookmarks), paste a URL and choose **Bookmark page**. Stylenome stores the address and save metadata without visiting the page.                                    |
| Manage bookmarks     | Keep up to 1,000 distinct links per account, including query strings and fragments. Select **Delete** twice to remove one.                                                                                              |
| Resize the sidebar   | Drag its edge or focus the handle and use the arrow keys. Double-click or press Enter to toggle. Shift-double-click or press Home to reset. The browser remembers your layout.                                          |
| Change the app theme | Open the header palette for light, dark, 30 presets, a two-color editor and saved palettes. Import or export JSON and adjust the switch effect and speed. Text adapts for readability and reduced motion skips effects. |

<a name="design-dna-of-a-whole-website"></a>

## Explore a design

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/extract-dark.svg" />
  <img alt="A magnifying glass separates a website into a fan of color swatches" src="docs/assets/extract-light.svg" width="100%" />
</picture>

Download the design as DTCG tokens, CSS variables, Figma variables, Penpot tokens, Storybook stories or a brand kit. `GUIDELINES.md` explains the rules to designers, and `DEVELOPER.md` shows developers how to apply them.

Start with `DESIGN.md` for a readable guide to the site's visual language. It covers color roles, type scales, spacing, shape, component states, responsive behavior, motion, voice, accessibility and page patterns. Reference screenshots help you check how the rules work together.

### Design decisions

How should a heading scale on a phone? If the heading shrinks while body text stays the same size across every sampled width, **Design decisions** shows the size pairs and recommends keeping body text fixed. If the body size changes even once, the rule no longer applies.

### Layout and accessibility

**Layout relationships** lists the space between neighboring blocks, such as a heading and the text below it, and the column grids found. **Accessibility** counts text below AA contrast, controls that show no focus, controls without a name and images without alternative text, page by page. These are automatic checks. Test with a keyboard and a screen reader too.

### Components and themes

**Component variants** shows the eight most frequent style and state combinations for each component kind at **1440, 768 and 390 px**. Expand a component to compare them. Each width has its own counts.

In **Themes**, choose a desktop page and a theme to compare with the default. Split swatches show the default on the left. Expand the rows for computed styles, CSS variables, switch transitions, animation frames and changes under reduced motion. The design Markdown includes a summary. Older designs remain readable and need a rescan to collect theme evidence.

> [!NOTE]
> **All pages** follows public links. Login-only screens and content that requires a form or a non-GET request can be missing. On Three.js, WebGL and canvas sites, a screenshot may show a frame. With the motion option on, Stylenome also records a WebGL2 scene on the first page and replays it offline. WebGL1, WebGPU and scenes drawn in workers or frames are not recorded. See [advanced interactive capture](ROADMAP.md#advanced-interactive-capture).

<details>
<summary><strong>Scan coverage, responsive sampling and time limits</strong></summary>

Stylenome checks `robots.txt` and sitemaps, follows same-site links including pagination and hash routes, and tries common paths such as `/pricing` and `/login`. Large, blocked or unlinked sites may have gaps.

Chromium checks the first four pages at desktop, tablet and mobile widths. It then samples desktop elements with a decreasing budget after page 30. Design and text scans run page scripts and scroll through content. They prevent reveal effects from reversing and show remaining hidden content below the first screen before reading it.

| Scope                   | Limit                                                                       |
| ----------------------- | --------------------------------------------------------------------------- |
| **All pages** (default) | 5,000 pages, four hours, 4 GiB of transfer and 200,000 connections per pass |
| Optional text pass      | Separate budget with the same limits                                        |
| Smaller design scans    | 15 minutes                                                                  |
| Discovery               | 200 sitemap files and 5,000 distinct links per captured viewport            |

The local API processes one job at a time. Restarting it interrupts unfinished jobs. Rescans retain the original page limits.

</details>

<details>
<summary><strong>How Stylenome verifies decisions, component states and themes</strong></summary>

The **Design decisions** section of the Markdown exports corresponds to `decisions.principles` in `dna.json` (`decisions.version` is 1). Each entry includes the situation, recommendation, reasoning, trade-off and evidence. Other rules cover repeated button fills, borders without visible shadows and section padding at least three times the typical gap. Button evidence includes up to four zero-based references into `pages`. These rules run without AI. Mashups and scans without matching evidence omit this section. Older scans retain their original evidence when opened.

State declarations come from matching simple selectors in accessible stylesheets under active media queries. They describe CSS rules, not simulated events or the final cascade. Cross-origin stylesheets and complex selectors may be absent.

Stylenome checks the first four pages at desktop width. It tests system light and dark preferences and up to 12 named CSS switches per page on `html` or `body`, including `.dark`, `.theme-ocean` and `[data-theme="ocean"]`. Only alternatives that change sampled evidence appear. The scanner applies selectors directly without clicking controls. Script-only themes, nested scopes, very short effects and changes outside the sample can be missed. The separate motion scan records interactions.

</details>

<a name="brand-kit-design-tokens-and-component-variants"></a>

### Brand kit and tokens

**Design tokens** exports DTCG JSON and CSS custom properties from saved designs and mashups. Names match across formats, so `space.gap` becomes `--space-gap`.

**Download brand kit** sits beside the save button on a completed website scan. You can also right-click a saved website, a scan history row or the design page. Rescan older sites to collect individual images and responsive evidence.

**Brand kit ZIP** contains both token files, a versioned `manifest.json` with page and asset sources, and rendered PNG crops. The first four pages contribute up to 40 references, with 16 capture attempts and an 8 MiB image budget. Embedded logos can have only a page URL. A null file means no copy was available. Images include their rendered background. Check usage rights before reuse.

<details>
<summary><strong>Older scans and owner-only download endpoints</strong></summary>

Older scans provide tokens, the manifest and a saved screenshot when available.

Owner-only downloads use `GET /api/v1/library/{id}/{tokens.json|tokens.css|brand-kit.zip}`. Verify with `bun run test`, `bun run test:integration` and `bun run test:e2e tests/e2e/design-exports.spec.ts` after building.

</details>

## Work with saved designs

### Compare scans

Open a finished website scan and choose an earlier one under **Token drift**. A rescan keeps the result it replaces, so **Before the last rescan** shows what changed on the website since then. Up to nine earlier results stay available, and you can also choose any other scan in your library. Screenshots of the same page are compared too, with the changed areas outlined.

Under **Repeat this scan**, choose every day, week or month. Scans run while Stylenome runs and never start an AI model.

Each change shows the old and new values, element counts, components and CSS variables. Matching screenshots appear side by side. The comparison flags different websites or page counts.

A role counts as drifted if it appears, disappears or changes beyond the threshold below. Smaller differences include changes below the threshold and values without a role. The comparison is deterministic and runs without AI.

| Color distance            | Size | Font weight | Line height | Letter spacing |
| ------------------------- | ---- | ----------- | ----------- | -------------- |
| 2 (black to white is 100) | 1 px | 50          | 0.05        | 0.2 px         |

### Create a mashup

1. Select at least two indexed websites in **Scan history** or **Library** and choose **Mash up selected**.
2. Pick a source for each part of the design. Try the colors of one site with the typography and spacing of another. You can also mix shape, components, motion, responsive behavior and voice.
3. Adjust accent, hue, radius, spacing or motion in the local preview. A sample page shows the mix with its buttons, cards, form and movement, in light and dark and at phone, tablet and desktop width. It uses extracted tokens and available local fonts. Select **Create mashup** to save.

To switch sources, expand **Choose indexed websites** and start a new draft. Only selected designs feed previews, menus and suggestions. A new draft replaces unsaved edits.

<details>
<summary><strong>Selection shortcuts and optional AI suggestions</strong></summary>

In Scan history, Library and Mashup, click a checkbox and Shift-click another to check or uncheck the range between them. Shift-click again to adjust the endpoint. **Select all** adds every eligible item matching the current filter. **Deselect all** clears the entire selection, including hidden items.

**With AI enabled**, the editor requests five directions at once. The first fills the controls. Compare another card with your draft before applying it. When the model gives fewer, mixes built from the measurements of your designs fill in. They are labeled **Measured**, and the editor says why. Manual changes take priority while suggestions load.

Try **Preview edit** with `Keep the colors, set the gap to 12px and remove motion`, or choose **Suggest 5 designs** with or without a prompt. Compare, apply or discard the result before saving.

For suggestions, the model receives the current draft with numeric source indices and compact design summaries for up to 20 designs (current choices first, then library order). Requests with a prompt also include the instruction and candidate names. No screenshots, page text or account IDs are needed. Use a local provider for private inference. With AI disabled or unavailable, all source menus, overrides, preview and saving remain available.

</details>

<a name="all-text-of-a-whole-website"></a>

### Full-site text

In **New scan**, keep **Also save all text from every page** checked. Download **All website text** from the finished design. Open `CONTENT.md` to read the combined text or `report.json` to see where coverage stopped.

Each page has its own Markdown, server HTML and rendered HTML. Capture includes closed panels, tabs, “load more” lists, frames, attributes, metadata and rotating headlines.

The report lists failed pages, `robots.txt` exclusions, limits, other sites and non-page files such as PDFs. Text drawn in images or canvas, login-only screens and content requiring forms or non-GET requests are outside coverage.

<a name="animations-transitions-and-interactions"></a>

### Motion replay

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/motion-dark.svg" />
  <img alt="A bouncing ball traces a rainbow arc over a keyframe timeline" src="docs/assets/motion-light.svg" width="100%" />
</picture>

Keep **Also rebuild animations and interactions** checked when scanning. Open **Preview animations** on the design page or download `replay.html` for offline use. Choose **Replay** to watch an effect and **View CSS** to copy its rule.

Chromium scrolls, hovers, tabs through controls and presses buttons, tabs and disclosures. It groups CSS animations, transitions, Web Animations and script-driven style changes by the action that triggered them.

| File          | Use                                                                         |
| ------------- | --------------------------------------------------------------------------- |
| `replay.html` | Inspect first-page effects on sample elements with speed and theme controls |
| `motion.css`  | Copy reconstructed animations and transitions                               |
| `motion.js`   | Run scroll reveals and click states without dependencies                    |
| `motion.json` | Read the structured capture                                                 |
| `MOTION.md`   | Look up effects and element order                                           |
| `scene.html`  | Replay a recorded 3D scene. Scroll, point or drag to move through it        |
| `SCENE.md`    | Read the camera, objects, lights and materials, with a three.js start       |

The last two appear only when the page has a WebGL2 scene. Recording one adds one to three minutes to a scan. Shaders, models and textures belong to the source website, so use the replay for study and build your own scene from `SCENE.md`. Elements that follow scrolling or the pointer are listed separately, with CSS that uses `animation-timeline`.

The **Experience and interaction** section of `DESIGN.md` says in words how the site behaves: its pace, entrances, reveals, pinned scenes and pointer response.

### Inspect a sequence

In **Sequences**, choose an action and trigger it by hovering, focusing or toggling a state. The preview uses sample elements.

- **From start** plays the entry. **Exit** plays a recorded return.
- **Timeline** lets you pause overlapping keyframes on a shared clock. A loop contributes one cycle.
- **Scroll** over a scroll-linked preview to scrub through its normalized range.

<details>
<summary><strong>JavaScript player example and capture limits</strong></summary>

To reuse a sequence, load `motion.js` and supply the parsed version 2 `motion.json` report and your own elements in the order listed in `MOTION.md`. The player uses the browser's Web Animations API.

```js
const entry = window.StylenomeSequence(report, 0, [panel, title, icon]);
entry.play();
// Pause and inspect a point in milliseconds.
entry.pause();
entry.seek(250);
// Call entry.dispose() when the component unmounts.
```

The animation model follows [Reanimate](https://github.com/reanimate/reanimate): an animation is a duration and a function of time, combined in sequence or in parallel. It is rewritten in TypeScript in `packages/motion`.

Capture is bounded to 40 distinct effects per trigger, 120 total, 80 occurrences per phase and 480 overall. The recorder samples inline style changes and reads CSS and Web Animations keyframes. Late script updates can fall outside the observation window. Scroll-linked timing is normalized to one second. Source scroll ranges, canvas and WebGL drawings, Lottie artwork, mobile gestures and content behind links or forms are outside capture. Existing saved replays keep their original format.

</details>

## CLI

After installing dependencies and Chromium from the [quick start](#quick-start), build the CLI once. These commands run without PostgreSQL or the dashboard.

```sh
bun run build:cli
node apps/cli/dist/index.js doctor
```

<a name="run-a-fixture-scan-without-postgresql"></a>

| Task                          | Command                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| Scan the offline fixture      | `node apps/cli/dist/index.js scan --out ./data`                         |
| Export a JSON or CSS artifact | `node apps/cli/dist/index.js export <artifact-key> --from ./data`       |
| Collect public site text      | `node apps/cli/dist/index.js scrape https://example.com --out ./scrape` |
| Capture public page motion    | `node apps/cli/dist/index.js motion https://example.com --out ./motion` |

The fixture scan prints artifact keys and SHA-256 hashes. Replace `<artifact-key>` with a printed key. The CLI and PostgreSQL worker share the same fixture extraction pipeline.

**Scrape** follows sitemaps and same-site links, including query strings and `#/` routes. It defaults to 500 pages. Use `--max-pages` for up to 5,000. **Motion** accepts `--pages` for up to five pages.

## MCP server

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/connect-dark.svg" />
  <img alt="Design files connect through Stylenome to a coding terminal" src="docs/assets/connect-light.svg" width="100%" />
</picture>

By default, only the owner can open a design, its screenshots and its downloads. To share one design, right-click it in the library and select **Create share link**. That copies a link to a sample page in the design, which anyone who has it can open. The design's own page also has the links for a local coding agent.

> [!WARNING]
> Anyone who can reach the API and has the link can read that design and its screenshots without logging in, even after a rescan. **Revoke links** ends access. Keep the API on loopback. Local agents may forward results to their model.

1. Copy the ready-made Claude command or the MCP URL from the design page. The URL looks like `http://127.0.0.1:4000/api/v1/share/<token>/mcp`.
2. Run `claude mcp add --transport http stylenome <link>` with the copied MCP URL.
3. Ask the agent to call `get_design_overview` and `get_tokens`, then use `check_css` to check its work.

For a hosted assistant that cannot reach your computer, attach `DESIGN.md`, `CLAUDE.md` or `AGENTS.md` instead.

### MCP tools

| Tool or resource                             | Result                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `get_design_overview` and `get_design_brief` | Design philosophy and the saved brief, in full or by part                                  |
| `get_tokens`                                 | CSS, Tailwind v4 theme or JSON                                                             |
| Sections and components                      | Individual design sections, recipes and states as CSS                                      |
| Screenshots, text and motion                 | Reference images split for tall pages, plus saved text and rebuilt motion when available   |
| `check_css`                                  | Unrecognized colors, fonts, type sizes, radii and spacing with the closest matching tokens |
| `ask_design` and `plan_screen`               | Optional model responses using the whole design file, including the brief                  |

Measurements and CSS checks are deterministic. Only the last two tools require an AI provider. They share a limit of 20 calls per minute across all designs.

<details>
<summary><strong>Inspect the connection or replace an older link</strong></summary>

The MCP endpoint replaces `DESIGN.md` at the end of a share URL with `mcp`. Older `/api/v1/dna/<id>/…` links require a login. Create a share link and reconnect your tools.

Run `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP** and paste the MCP link. The server refuses other web origins and checks `Host` to prevent DNS rebinding. `bun run test` runs a real client in `tests/security/mcp.test.ts`.

</details>

## Optional AI

Stylenome uses measured values and rule-based principles by default. Enable a provider to add design interpretations, a five-part brief and suggestions for mashups. Where an interpretation differs from the measured tokens, use the tokens.

> [!IMPORTANT]
> Scans can send sampled observations and up to three screenshots to the configured provider. Brief requests can also include up to 20,000 characters of saved website text. Choose local Ollama to keep inference on your computer. Review [what each provider receives](docs/adr/0008-local-ai.md) before enabling one.

### Run a model locally

Save one provider configuration in `.env`, restart the API, then start a new scan or rescan a saved design. Existing designs stay unchanged until rescanned.

**Ollama** runs locally. Run `ollama pull <model>` first and use the same model name below.

```sh
STYLENOME_AI_PROVIDER=ollama
STYLENOME_AI_MODEL=<model>
```

<details>
<summary><strong>OpenRouter and OmniRoute configuration</strong></summary>

**OpenRouter** accepts only free models through its [official SDK](https://openrouter.ai/docs/sdks/typescript). The automatic choice varies. For consistent selection, choose a specific `:free` ID from the [model list](https://openrouter.ai/models?q=free).

```sh
STYLENOME_AI_PROVIDER=openrouter
STYLENOME_AI_API_KEY=<your OpenRouter key>
STYLENOME_AI_MODEL=openrouter/free
```

**OmniRoute** runs locally and forwards prompts to connected services. Set routes and budgets in its dashboard. The free-model restriction does not apply. Once it is set in `.env`, `bun run dev:local` and `bun run stack:up` start it in Docker too. See the [OmniRoute setup guide](docs/omniroute.md). Set `STYLENOME_AI_BACKUP_KEY` to an OpenRouter key to use its free models whenever OmniRoute fails.

```sh
STYLENOME_AI_PROVIDER=omniroute
STYLENOME_AI_API_KEY=
STYLENOME_AI_MODEL=auto
```

</details>

### AI design DNA

The model constructs the identity, principles and usage rules across color, typography, spacing, shape, components, motion, responsive behavior, voice, accessibility, themes, variables and page structure. It selects primary component variants and motion defaults from measured alternatives and names semantic CSS aliases (`--dna-*`). The versioned `construction` field in `dna.json` includes the provider configuration ID, vision usage, decisions, evidence keys and model-reported confidence.

Invalid decisions are retried once. If the model fails or cannot be reached, the scan still finishes with the measured design, and **Limits of this file** in DESIGN.md says that the AI step was skipped. Run `bun run test:unit` to verify construction with a fixture model.

### In-depth design brief

After AI construction succeeds, the design is usable while Stylenome writes the brief in the background. Each part gets its own request.

1. Design philosophy
2. Information architecture and navigation
3. Visual language and layout
4. Interaction, content and experience
5. Applying the design to new screens

The brief appears on the design page, in `brief.json` and under **In-depth design brief** in the three Markdown exports. A free model can take several minutes. Failed parts are named and skipped. Choose **Rewrite the brief** to run it again.

## Self-host

> [!NOTE]
> The CLI `scan` command accepts only the bundled fixture at `https://stylenome.test/`. The containers scan public websites through an [isolated scanner](docs/deployment/isolation.md).

### Everything in Docker on this computer

This runs local mode in containers: the web app, API, scanner, PostgreSQL, MongoDB, Redis, Nginx and [OmniRoute](docs/omniroute.md). It shares its databases and `./data` with `bun run dev:local`, so stop that first. In the other direction, `bun run dev:local` removes these app containers itself and keeps the databases running.

```sh
bun run stack:up
```

Open <http://127.0.0.1:8080>. `bun run stack:stop` turns the stack off and `bun run stack:up` turns it on again. `bun run infra:down` also removes the containers, but keeps the images and data. The first build takes several minutes.

### On a server

The server stack has one operator account, or [open sign-up](docs/deployment/caddy.md#let-anyone-sign-up), and requires a login for every scan. Keep the committed lockfile, run `bun install` and use `bun run setup` to create `.env`. Set a URL-safe `POSTGRES_PASSWORD`, then start the stack.

```sh
docker compose up -d --build
```

Migrations run before the API starts. PostgreSQL, MongoDB and artifacts use separate persistent volumes. Redis holds only short-lived counts. The web and API ports bind to loopback. See the [deployment guide](docs/deployment/local-compose.md) for Chromium sandbox requirements and [deployment and rollback](docs/deployment/pipeline.md) for the private VPS, Nginx gateway and Rust/Wasm build. To share one VPS between projects with HTTPS, see [Caddy](docs/deployment/caddy.md). To reset a forgotten operator password, turn on [email](docs/email.md).

### Containers and images

**Computer** is `bun run stack:up`. **Server** is the VPS stack from the [deployment guide](docs/deployment/pipeline.md).

| Container   | Image                                       | What it does                                                                   | Runs on          |
| ----------- | ------------------------------------------- | ------------------------------------------------------------------------------ | ---------------- |
| `gateway`   | `nginxinc/nginx-unprivileged:stable-alpine` | Nginx. The one address you open. Passes requests to `web` and `api`            | Both             |
| `web`       | Built here (Bun)                            | The website and dashboard                                                      | Both             |
| `api`       | Built here (Node.js)                        | Accounts, saved designs, scans and AI requests                                 | Both             |
| `scanner`   | Built here (Node.js, Chromium)              | Opens websites in an isolated browser                                          | Both             |
| `egress`    | Built here (Node.js)                        | The scanner's only way out. Blocks private addresses                           | Both             |
| `worker`    | Built here (Node.js, Chromium)              | Runs queued single-page scans                                                  | Server           |
| `migrate`   | Built here (Node.js)                        | Updates the PostgreSQL tables, then exits                                      | Both             |
| `postgres`  | `postgres:17.7-alpine`                      | Accounts, sessions, bookmarks and design records                               | Both             |
| `mongo`     | `mongo:7`                                   | Files of saved designs, such as screenshots and text                           | Both             |
| `redis`     | `redis:7-alpine`                            | Short-lived request and failed-login counts                                    | Both             |
| `omniroute` | `cheaperinference/omniroute:3.8.56`         | Optional AI router. See the [guide](docs/omniroute.md)                         | Both             |
| `caddy`     | `caddy:2-alpine`                            | HTTPS and domains for every project. See the [guide](docs/deployment/caddy.md) | Server, separate |

`migrate` shows as exited once it has finished. Caddy is in its own Compose project, [compose.caddy.yml](compose.caddy.yml), because one Caddy serves all projects on a server. A computer without a public domain does not need it.

<a name="run-locally"></a>

### Develop with PostgreSQL and the worker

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

Development Compose publishes PostgreSQL on `127.0.0.1:15433`, MongoDB on `17017` and Redis on `16379`, all on loopback, to avoid conflicts with local installations. MongoDB is used only by local mode with [database storage](docs/adr/0016-databases.md). These ports stay below 49152 because Windows reserves changing blocks of ports above it. If your .env file uses earlier Compose ports, copy the ports from .env.example and rerun the infrastructure and migration commands above. Setup preserves existing .env files.

Without Compose, skip `bun run infra:up` and set `DATABASE_URL` in `.env` to your local database before migrating.

Open the [landing page](http://127.0.0.1:3000), check [API readiness](http://127.0.0.1:4000/ready) or inspect [OpenAPI JSON](http://127.0.0.1:4000/api/v1/openapi.json). To test the API, create a project for `https://stylenome.test/`, submit a single-page scan and poll its ID for status and artifact references. See [API examples](docs/api/foundation.md).

### Preview the landing page

To start just the landing page after installing dependencies, run `bun run turbo run dev --filter=@stylenome/web`. This builds the shared packages first. The sample requires no API or database.

The interactive report uses a static selection of fixture colors and typography. Select a swatch, font or size to inspect and copy its CSS. **Export CSS** downloads the color variables.

## Repository

Stylenome is a TypeScript monorepo. [Bun workspaces](package.json) link the apps and libraries. [Turborepo](turbo.json) schedules builds and type checks in dependency order and caches their results.

Eight libraries are available on [GitHub Packages](https://github.com/HetulMistry?tab=packages). See the [installation guide and examples](docs/github-packages.md) for design analysis, CSS exports and motion timelines.

| Area                    | Responsibility                                                      |
| ----------------------- | ------------------------------------------------------------------- |
| `apps/web`              | Astro landing page, dashboard and design reports                    |
| `apps/api`              | Fastify project and scan endpoints, request validation, and OpenAPI |
| `apps/worker`           | PostgreSQL-backed single-page scans                                 |
| `apps/scanner`          | Isolated public scans and their egress gateway                      |
| `apps/cli`              | Fixture analysis, website text, motion and artifact exports         |
| `packages/`             | Contracts, deterministic engines, and infrastructure adapters       |
| `infrastructure/`       | Docker build stages, Nginx, Caddy and deployment scripts            |
| `tests/`, `benchmarks/` | Controlled verification and [benchmarks](docs/performance.md)       |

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
