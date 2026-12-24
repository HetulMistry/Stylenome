# Repository map

| Group                | Workspaces                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Apps                 | `web` (landing, scan, account, and dashboard pages), `api`, `worker`, `cli`                                 |
| Shared               | `contracts`, `config`, `errors`, `logger`, `security`, `utils`, `design-schema`                             |
| Infrastructure       | `database`, `queue`, `storage`                                                                              |
| Pipeline             | `crawler`, `browser`, `extractor`, `intelligence`, `generator`, `exporters`, `dna`, `motion`, `mcp`, `core` |
| Extension boundaries | `ai`, `api-client`, `ui`                                                                                    |

The shared TypeScript base lives under `packages/typescript-config`. Lint and test configuration live at the repository root. The docs and benchmarks use repository files without separate app workspaces. `dna` turns website captures into design files and mashups. `motion` rebuilds captured animations and interactions. `mcp` serves one design as an MCP server and `ai` holds the optional model provider and the writer of the in-depth design brief. CDP, exploratory tooling, dedicated brand/token/component/layout engines, knowledge graph, plugin SDK, and a hosted multi-design MCP service remain planned.

The optional Rust median kernel lives in `packages/dna/wasm`. Deployment uses `infrastructure/deploy` and `infrastructure/nginx`. The [shared VPS guide](../deployment/pipeline.md#share-a-vps-with-other-projects) maps the Compose services and ports. The [operations plan](../deployment/pipeline.md#delivery-and-operations-plan) tracks proposed authentication checks, monitoring and recovery work alongside the existing GitHub Actions workflows.

`packages/dna/src/decisions.ts` derives guidance from sampled pages and measured styles. The JSON schema and Markdown renderer preserve the evidence alongside each recommendation.

[Advanced interactive capture](../../ROADMAP.md#advanced-interactive-capture) is future work spanning browser capture, motion replay and DNA evidence. The current pipeline does not extract Three.js scene state or interactions drawn within WebGL and canvas surfaces.
