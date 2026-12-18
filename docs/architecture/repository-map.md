# Repository map

| Group                | Workspaces                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Apps                 | `web` (landing, scan, account, and dashboard pages), `api`, `worker`, `cli`                                 |
| Shared               | `contracts`, `config`, `errors`, `logger`, `security`, `utils`, `design-schema`                             |
| Infrastructure       | `database`, `queue`, `storage`                                                                              |
| Pipeline             | `crawler`, `browser`, `extractor`, `intelligence`, `generator`, `exporters`, `dna`, `motion`, `mcp`, `core` |
| Extension boundaries | `ai`, `api-client`, `ui`                                                                                    |

The shared TypeScript base lives under `packages/typescript-config`. Lint and test configuration live at the repository root. The docs and fixture benchmark use repository files without separate app workspaces. `dna` turns website captures into design files and mashups. `motion` rebuilds captured animations and interactions. `mcp` serves one design as an MCP server and `ai` holds the optional model provider and the writer of the in-depth design brief. CDP, exploratory tooling, dedicated brand/token/component/layout engines, knowledge graph, plugin SDK, and a hosted multi-design MCP service remain planned.

The optional Rust median kernel lives in `packages/dna/wasm`. Deployment uses `infrastructure/deploy` and `infrastructure/nginx`.
