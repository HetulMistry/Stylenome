# Contributing

Use Node.js 24 LTS and the Bun version in the root manifest. Install once from the repository root, run `bun run setup`, and follow the README for PostgreSQL and Chromium. Tests use the bundled fixture.

```sh
bun run format:check
bun run lint
bun run typecheck
bun run test
bun run build
bun run db:migrate
bun run test:integration
bun run test:e2e
```

Run integration tests against a disposable migrated PostgreSQL database and export its `DATABASE_URL` in the shell. Install Playwright Chromium before running browser tests. For SQL changes, review a Drizzle-generated candidate with `bun run db:generate` and author the ordered SQL migration under `packages/database/migrations`. `bun run db:migrate` reads that directory and tracks applied filenames. Never modify a migration that operators have already applied.

Use Conventional Commits (see the [committing guide](docs/committing.md) for commit grouping, scopes, `Refs:` trailers, hooks, and verification) and include verification details in pull requests. Frontend design work requires the project owner’s design resources.

## Release tags

Use annotated Git tags on the exact tested commit. Keep application and package versions independent.

- **Application** — Use `v<version>`, starting with `v0.1.0-alpha.1`. Increment the prerelease number for each alpha, then use `v0.1.0-beta.1` for the first beta and `v0.1.0` for the stable release. Tag only an approved application release after CI passes. The root manifest, `apps/*`, the workspaces that are never published, `version` in `packages/contracts` and the MCP server all carry this version, without the `v`.
- **Libraries** — After [GitHub Packages publication](docs/github-packages.md#manual-release), tag each newly published version as `stylenome-<name>@<version>` on the workflow's head SHA. For example, `stylenome-dna@0.1.0` identifies the source for `@hetulmistry/stylenome-dna@0.1.0`. Skip previews, unpublished version bumps and versions already released.

Push only the intended tag refs. Never move a published tag. A tag records a release. [VPS deployment](docs/deployment/pipeline.md) and package publication have separate triggers.
