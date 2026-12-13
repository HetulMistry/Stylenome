# Stylenome

Stylenome is an open-source, self-hostable foundation for deriving reusable brand kits and design systems from websites. The current scan runs the bundled design fixture in Chromium and produces evidence-backed color and typography observations, JSON and CSS exports, and a screenshot. It uses the same extraction pipeline from the CLI and the PostgreSQL-backed worker.

## Run locally

Use Node.js 24 LTS, pnpm 12.29.0, and Docker Compose or a local PostgreSQL instance. Install Chromium through Playwright. Use a regular OS user with Chromium sandbox support.

```sh
pnpm install
pnpm setup
pnpm exec playwright install chromium
pnpm infra:up
pnpm build:services
pnpm db:migrate
pnpm dev
```

The web placeholder listens on [port 3000](http://127.0.0.1:3000). The API provides [readiness](http://127.0.0.1:4000/ready) and [OpenAPI JSON](http://127.0.0.1:4000/api/v1/openapi.json). The web app is a placeholder pending design resources. For development without Compose, set `DATABASE_URL` in `.env` and run the same migration against that database.

## Run a fixture scan without PostgreSQL

```sh
pnpm build:cli
node apps/cli/dist/index.js doctor
node apps/cli/dist/index.js scan --out ./data
node apps/cli/dist/index.js export <artifact-key> --from ./data
```

The scan prints artifact keys and SHA-256 hashes. Supply a JSON or CSS artifact key to the export command. To use the API, create a project for `https://stylenome.test/`, send a single-page scan request, and poll the scan ID for status and artifact references. [API examples](docs/api/foundation.md)

## Self-host

Run `pnpm install` and retain the generated lockfile before building the containers. Copy `.env.example` to `.env` or use `pnpm setup`. Configure `POSTGRES_PASSWORD` using URL-safe characters and run `docker compose up -d --build`. The migration service runs before the API. The stack uses separate persistent database and artifact volumes and binds the web and API ports to loopback. See the [deployment guide](docs/deployment/local-compose.md) for sandbox support and operational details.

## Repository

| Area                    | Responsibility                                                      |
| ----------------------- | ------------------------------------------------------------------- |
| `apps/web`              | Next.js placeholder with Tailwind and TanStack Query                |
| `apps/api`              | Fastify project and scan endpoints, request validation, and OpenAPI |
| `apps/worker`           | PostgreSQL-backed fixture execution                                 |
| `apps/cli`              | Standalone fixture analysis and artifact access                     |
| `packages/`             | Contracts, deterministic engines, and infrastructure adapters       |
| `infrastructure/`       | Docker build stages                                                 |
| `tests/`, `benchmarks/` | Controlled verification and fixture timing                          |

Stylenome currently accepts the fixture URL only. Public URL scanning, domain crawling, semantic tokens, component inference, authenticated deployment, and optional AI integrations are tracked in the [roadmap](ROADMAP.md). Read the [architecture](ARCHITECTURE.md), [repository map](docs/architecture/repository-map.md), and [security model](SECURITY.md) before extending the system.

[Contributing](CONTRIBUTING.md) · [Apache-2.0 license](LICENSE)
