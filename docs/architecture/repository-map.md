# Repository map

| Group                | Workspaces                                                                          |
| -------------------- | ----------------------------------------------------------------------------------- |
| Apps                 | `web` (landing, scan, login, and dashboard pages), `api`, `worker`, `cli`           |
| Shared               | `contracts`, `config`, `errors`, `logger`, `security`, `utils`, `design-schema`     |
| Infrastructure       | `database`, `queue`, `storage`                                                      |
| Pipeline             | `crawler`, `browser`, `extractor`, `intelligence`, `generator`, `exporters`, `core` |
| Extension boundaries | `ai`, `api-client`, `ui`                                                            |

The shared TypeScript base lives under `packages/typescript-config`. Lint and test configuration live at the repository root. The docs and fixture benchmark use repository files without separate app workspaces. Browser crawling and CDP, exploratory tooling, dedicated brand/token/component/layout/motion engines, knowledge graph, plugin SDK, and MCP service remain planned.
