# Foundation API

Create a project with `POST /api/v1/projects` and JSON body `{"name":"Fixture","url":"https://stylenome.test/"}`. Use its returned `id` in `POST /api/v1/projects/<projectId>/scans` with JSON body `{"mode":"single-page"}`. Poll `GET /api/v1/scans/<scanId>` with the ID from the second response. Completed scans include references to JSON, CSS, and PNG artifacts. The worker writes the files to `STORAGE_ROOT`.

In local mode (`bun run dev:local`), a project accepts any public page URL, belongs to the account whose session created it, and `GET /api/v1/scans/<scanId>/artifacts/<json|css|png>` returns the artifact contents.

Local mode also serves these routes. All but the share links need a session, a design answers only to its owner, and every `POST` except the MCP route needs the web origin.

| Route                                                  | Purpose                                                                                   |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `POST /api/v1/auth/register`, `login`, `logout`        | Accounts and sessions                                                                     |
| `POST /api/v1/library/scans`                           | Scan a website: `{"url":"https://example.com","maxPages":12,"motion":true}`               |
| `GET /api/v1/library`, `GET /api/v1/library/<id>`      | Scan history and one design                                                               |
| `POST /api/v1/library/<id>`, `<id>/delete`             | Rename, save or delete                                                                    |
| `POST /api/v1/library/<id>/rescan`                     | Scan the website again; the id and design links stay                                      |
| `POST /api/v1/library/<id>/brief`                      | Have the AI write or rewrite the design brief (needs a configured model)                  |
| `POST /api/v1/library/mashups`                         | Combine finished designs                                                                  |
| `POST /api/v1/library/<id>/share`, `<id>/share/revoke` | Create or get the share link, and revoke it                                               |
| `GET /api/v1/library/<id>/compare?with=<id>`           | Compare with an earlier scan, or with `previous`                                          |
| `GET /api/v1/dna/<id>/DESIGN.md`                       | Design file for its owner, also `CLAUDE.md`, `AGENTS.md`, `CONTENT.md` and `shots/<file>` |
| `GET /api/v1/dna/<id>/motion/replay.html`              | Rebuilt motion; also `motion.css`, `.js`, `.json`, `MOTION.md`                            |
| `GET /api/v1/share/<token>/DESIGN.md`                  | The same files through a share link, without a session                                    |
| `POST /api/v1/share/<token>/mcp`                       | MCP server of a shared design (streamable HTTP, no sessions)                              |

`STYLENOME_PUBLIC_URL` changes the address written into design links.

## Share links

`POST /api/v1/library/<id>/share` returns `{"createdAt","link","mcp"}`. It returns the active link when there is one. Under `/api/v1/share/<token>/` are the same files as under `/api/v1/dna/<id>/`, without a session. A revoked, unknown or deleted link answers `404`. In library responses, `share` is that object or `null`, and `link`, `thumbnail` and the other owner files are paths on the API.

## Comparing scans

`GET /api/v1/library/<id>/compare?with=<id|previous>` compares a scan with another one of the same account, or with the result its last rescan replaced. The response has `version: 1`, the two scans as `before` and `after`, `changes`, the number of `unchanged` tokens and `notes` on what makes the scans less comparable. Each change has `group`, `token`, `kind` (`changed`, `added` or `removed`), `before`, `after`, `drift`, `difference` and `evidence` for both sides. The schema is `comparisonSchema` in `@stylenome/contracts`.

## MCP access

`/api/v1/share/<token>/mcp` needs no session: the random token is the permission. It is stateless streamable HTTP. A request is refused with `403` when its `Origin` is not the web origin (`INVALID_ORIGIN`) or its `Host` is not the loopback address or the host of `STYLENOME_PUBLIC_URL` (`INVALID_HOST`). The route allows 600 requests a minute per client. `ask_design` and `plan_screen` need a configured model, run two at a time at most, and share a limit of 20 calls a minute; beyond it they return an error result.

## Accounts

Five failed logins for an email lock it for five minutes (`429 TOO_MANY_ATTEMPTS`), and `login` and `register` are limited to 10 a minute per client. The session cookie is `HttpOnly` and `SameSite=Strict`, and also `Secure` when `STYLENOME_PUBLIC_URL` is HTTPS. Signed sessions survive restarts for up to seven days. Logout removes the token hash from the local allowlist. In worker mode the web origin determines the Secure flag and the first account is the only operator. Auth responses are sent with `Cache-Control: no-store`. Every non-safe request must carry the web origin.

To test the MCP route by hand, see "MCP server" in the README.

List endpoints accept `limit` and `offset`. The error envelope includes `code`, `message`, and `requestId`. Fetch `GET /api/v1/openapi.json` from the running API for its route and input schema.
