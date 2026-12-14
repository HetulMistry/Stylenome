# Stylenome

Stylenome is a free, open-source, self-hosted, TypeScript-first website design intelligence platform. Preserve deterministic processing, user-owned data, and optional local AI. The published web interface awaits design resources from the project owner. Keep the current Next.js placeholder minimal.

For product UI work, follow [Frontend implementation](docs/adr/0014-frontend.md). Use the bundled Unslop workflow for design direction and Unslop Anything for final review. Keep shadcn/ui as the component base and use at most one animation library. The project owner must explicitly authorize changes to this policy, the review order, or the pinned tool versions.

Applications live in `apps/`. Share validated contracts and design schemas under `packages/`. The API owns queue creation and request boundaries. The independent worker and standalone CLI share `@stylenome/core`. Internal dependencies use `workspace:*`, explicit ESM exports, and strict TypeScript. Keep database migrations additive and machine-readable results versioned. Preserve source observations and evidence references.

The initial scanner is limited to the bundled fixture. Keep Chromium sandboxing, bounded execution, offline routing, and the local-only deployment model. Add external crawling only with verified network-level destination enforcement and testable redirect and subresource controls. Add no mandatory commercial service, cloud API, model dependency, or telemetry.

Use `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and the documented integration checks. Use only controlled fixtures in automatic tests. Add tests when they verify a changed behavior or meaningful security boundary. Follow Conventional Commits and document the implemented state accurately. A feature is complete when it works from its documented entry point and its output, failure handling, and verification are reproducible. Record future modules in the repository map and roadmap without publishing placeholder implementations.
