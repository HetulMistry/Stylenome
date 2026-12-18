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

Use Conventional Commits and include verification details in pull requests. Changesets will track package changes when publication is enabled. Frontend design work requires the project owner’s design resources.
