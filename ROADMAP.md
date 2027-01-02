# Roadmap

1. Foundation verification in a network-enabled environment, including the lockfile, browser, and Compose.
2. Website ingestion with safe egress, robots and sitemap handling, crawl budgets, and representative page selection.
3. Brand intelligence with logo and imagery classification, typography, asset provenance, and brand kits.
4. Design tokens with perceptual palettes, semantic roles, typography and spacing scales, evidence, and themes.
5. Component families, variants, states, and responsive behavior.
6. A richer scan workspace. The report viewer shows a saved design with its audits, layout relationships, versions and exports.
7. Guidelines that adapt to a brand’s own rules. Evidence-backed `GUIDELINES.md` and `DEVELOPER.md` are generated for each design.
8. Deeper layout, motion and accessibility analysis. Contrast, visible focus, unnamed controls, missing image text and the space between blocks are measured. Results from a screen reader are not.
9. Publish the typed SDK, and sync with Figma and Penpot instead of importing files. DTCG, CSS, Figma variable, Penpot token and Storybook exports exist, and so does a per-design MCP server. A hosted multi-design service remains.
10. Choose and verify a local model. The Ollama provider is built and tested against a stand-in server. No model is bundled, downloaded or recommended yet, and quality with a real local model is unmeasured.
11. Governed overrides and alerts for scheduled scans. Daily, weekly and monthly scans, up to ten kept results, token drift and screenshot comparison exist.
12. Add optional GitHub Sponsors links to the public header and footer once the project can accept sponsorships.
13. Roles for the admin panel, with access by role that the API enforces on every route. Today every named admin has full control.

## Private beta operations

Follow the [delivery and operations plan](docs/deployment/pipeline.md#delivery-and-operations-plan). Prioritize authentication and session recovery tests, shared-host isolation, backup restoration and worker monitoring. Rehearse rollback before automating promotion.

## Advanced interactive capture

The motion capture records WebGL2 scenes on the first page and how they answer time, scrolling, the pointer and dragging. It writes an offline replay (`scene.html`) and a description of the camera, objects, lights and materials (`SCENE.md`). It also measures page elements that follow scrolling or the pointer. Controlled fixtures compare the pixels of a replay with the page, one written [by hand](tests/fixtures/scene.ts) and one [with three.js](tests/fixtures/three-scene.ts).

Future work:

- WebGL1, WebGPU, scenes drawn in workers and scenes inside frames.
- Transform feedback.
- Several window sizes and touch gestures. One 1024 by 640 window is recorded today.
- Scenes on pages after the first.

Keep Chromium sandboxing, network isolation, time limits and local storage in place. Report partial coverage when a scene cannot be observed reliably.
