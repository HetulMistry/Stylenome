# Stylenome

Stylenome is a free, open-source, self-hosted, TypeScript-first website design intelligence platform. Preserve deterministic processing, user-owned data, and optional local AI. Preserve the existing web interface when changing the Astro framework or tooling.

Write only the code required for the task. Reuse existing helpers where practical. Avoid speculative features, premature abstractions, and unrelated refactors. In the code you touch, remove confirmed dead code, unused imports, redundant comments, and commented-out code. Keep comments concise and use them to explain non-obvious decisions, constraints, or security boundaries. Preserve necessary validation, error handling, tests, and documentation.

For product UI work, follow [Frontend implementation](docs/adr/0014-frontend.md). Use the bundled Unslop workflow for design direction and Unslop Anything for final review. Keep shadcn/ui as the component base and use at most one animation library. The project owner must explicitly authorize changes to this policy, the review order, or the pinned tool versions.

Follow the [interaction design guidance](docs/adr/0014-frontend.md#interaction-design) across Stylenome. Keep everyday tasks fast and predictable. Use origin-aware transitions, tactile feedback and occasional exaggerated motion where they help people follow an action or explore a design. Let playful details come from the product itself, like the swatch deck's hidden palettes. Keep Easter eggs optional and reversible. Support touch, keyboard and reduced motion.

Applications live in `apps/`. Share validated contracts and design schemas under `packages/`. The API owns queue creation and request boundaries. The independent worker and standalone CLI share `@stylenome/core`. Internal dependencies use `workspace:*`, explicit ESM exports, and strict TypeScript. Keep database migrations additive and machine-readable results versioned. Preserve source observations and evidence references.

The initial scanner is limited to the bundled fixture. Keep Chromium sandboxing, bounded execution, offline routing, and the local-only deployment model. Add external crawling only with verified network-level destination enforcement and testable redirect and subresource controls. Add no mandatory commercial service, cloud API, model dependency, or telemetry.

Use `bun run build`, `bun run lint`, `bun run typecheck`, `bun run test`, and the documented integration checks. Use only controlled fixtures in automatic tests. Add tests when they verify a changed behavior or meaningful security boundary. Follow Conventional Commits and document the implemented state accurately. A feature is complete when it works from its documented entry point and its output, failure handling, and verification are reproducible. Record future modules in the repository map and roadmap without publishing placeholder implementations.
