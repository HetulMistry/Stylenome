# Foundation API

Create a project with `POST /api/v1/projects` and JSON body `{"name":"Fixture","url":"https://stylenome.test/"}`. Use its returned `id` in `POST /api/v1/projects/<projectId>/scans` with JSON body `{"mode":"single-page"}`. Poll `GET /api/v1/scans/<scanId>` with the ID from the second response. Completed scans include references to JSON, CSS, and PNG artifacts. The worker writes the files to `STORAGE_ROOT`.

In local mode (`pnpm dev:local`), a project accepts any public page URL, and `GET /api/v1/scans/<scanId>/artifacts/<json|css|png>` returns the artifact contents.

Local mode also serves these routes. All but the design files and screenshots need a session, and every `POST` needs the web origin.

| Route                                             | Purpose                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| `POST /api/v1/auth/register`, `login`, `logout`   | Accounts and sessions                                                       |
| `POST /api/v1/library/scans`                      | Scan a website: `{"url":"https://example.com","maxPages":12,"motion":true}` |
| `GET /api/v1/library`, `GET /api/v1/library/<id>` | Scan history and one design                                                 |
| `POST /api/v1/library/<id>`, `<id>/delete`        | Rename, save or delete                                                      |
| `POST /api/v1/library/<id>/rescan`                | Scan the website again; the id and design links stay                        |
| `POST /api/v1/library/<id>/brief`                 | Have the AI write or rewrite the design brief (needs a configured model)    |
| `POST /api/v1/library/mashups`                    | Combine finished designs                                                    |
| `GET /api/v1/dna/<id>/motion/replay.html`         | Rebuilt motion; also `motion.css`, `.js`, `.json`, `MOTION.md`              |
| `GET /api/v1/dna/<id>/DESIGN.md`                  | Shareable design file, also `CLAUDE.md` and `AGENTS.md`                     |
| `POST /api/v1/dna/<id>/mcp`                       | MCP server of a design (streamable HTTP, no sessions)                       |

`STYLENOME_PUBLIC_URL` changes the address written into design links.

List endpoints accept `limit` and `offset`. The error envelope includes `code`, `message`, and `requestId`. Fetch `GET /api/v1/openapi.json` from the running API for its route and input schema.
