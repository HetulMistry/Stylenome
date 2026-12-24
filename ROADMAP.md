# Roadmap

1. Foundation verification in a network-enabled environment, including the lockfile, browser, and Compose.
2. Website ingestion with safe egress, robots and sitemap handling, crawl budgets, and representative page selection.
3. Brand intelligence with logo and imagery classification, typography, asset provenance, and brand kits.
4. Design tokens with perceptual palettes, semantic roles, typography and spacing scales, evidence, and themes.
5. Component families, variants, states, and responsive behavior.
6. Scan workspace and full report viewer beyond the interactive landing page sample.
7. Adaptive, evidence-backed brand guidelines and developer documentation.
8. Layout, motion, accessibility, and design relationship analysis.
9. Exports and integrations for DTCG, Penpot, Figma, Storybook, and SDK. A per-design MCP server exists; a hosted multi-design service remains.
10. Optional local AI for interpretation and recommendations.
11. Scheduled scans, full version history, visual regression, and governed overrides. Token drift between two saved scans exists.
12. Add optional GitHub Sponsors links to the public header and footer once the project can accept sponsorships.

## Private alpha operations

Follow the [delivery and operations plan](docs/deployment/pipeline.md#delivery-and-operations-plan). Prioritize authentication and session recovery tests, shared-host isolation, backup restoration and worker monitoring. Rehearse rollback before automating promotion.

## Advanced interactive capture

The motion capture records WebGL2 scenes on the first page and how they answer time, scrolling, the pointer and dragging. It writes an offline replay (`scene.html`) and a description of the camera, objects, lights and materials (`SCENE.md`). It also measures page elements that follow scrolling or the pointer. A [controlled fixture](tests/fixtures/scene.ts) compares the pixels of a replay with the page.

Future work:

- WebGL1, WebGPU, scenes drawn in workers and scenes inside frames.
- Transform feedback.
- Several window sizes and touch gestures. One 1024 by 640 window is recorded today.
- Scenes on pages after the first.

Keep Chromium sandboxing, network isolation, time limits and local storage in place. Report partial coverage when a scene cannot be observed reliably.
