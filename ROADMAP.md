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

Follow the [delivery and operations plan](docs/deployment/pipeline.md#delivery-and-operations-plan). Prioritize authentication and session recovery tests, shared-host isolation, backup restoration and worker monitoring. Rehearse rollback before automating promotion. Revisit [shared rate limits and Redis](docs/adr/0015-redis.md) only when multiple API processes are needed and measurements justify another service.

## Advanced interactive capture

Future work will explore Three.js, WebGL and canvas experiences driven by scrolling, pointer movement or gestures. Start with a controlled local fixture that combines HTML controls with a rendered scene. Verify that a bounded replay can reproduce the same interaction at several viewport sizes and distinguish frame observations from DOM measurements. Keep Chromium sandboxing, network isolation, time limits and local storage in place. Report partial coverage when a scene cannot be observed reliably.
