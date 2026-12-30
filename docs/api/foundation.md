# Foundation API

Create a project with `POST /api/v1/projects` and JSON body `{"name":"Fixture","url":"https://stylenome.test/"}`. Use its returned `id` in `POST /api/v1/projects/<projectId>/scans` with JSON body `{"mode":"single-page"}`. Poll `GET /api/v1/scans/<scanId>` with the ID from the second response. Completed scans include references to JSON, CSS, and PNG artifacts. The worker writes the files to `STORAGE_ROOT`.

In local mode (`bun run dev:local`), authenticated projects belong to the account whose session created them. Only that account can read the project, start scans or download files from `GET /api/v1/scans/<scanId>/artifacts/<json|css|png>`. A request without a session cookie can still create an ownerless project accessible by ID. A stale or revoked cookie returns 401 on creation. Send the configured web origin on project and scan writes.

Local mode also serves these routes. All but the share links need a session, a design answers only to its owner, and every `POST` except the MCP route needs the web origin.

| Route                                                  | Purpose                                                                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/library/scans`                           | Scan a website: `{"url":"https://example.com","maxPages":12,"motion":true}`                               |
| `GET /api/v1/library`, `GET /api/v1/library/<id>`      | Scan history and one design                                                                               |
| `POST /api/v1/library/<id>`, `<id>/delete`             | Rename, save or delete                                                                                    |
| `POST /api/v1/library/<id>/rescan`                     | Scan the website again; the id and design links stay                                                      |
| `POST /api/v1/library/<id>/schedule`                   | Repeat the scan: `{"every":"day"}`, `week` or `month`, and `null` to stop                                 |
| `POST /api/v1/library/<id>/brief`                      | Have the AI write or rewrite the design brief (needs a configured model)                                  |
| `POST /api/v1/library/mashups`                         | Combine finished designs                                                                                  |
| `POST /api/v1/library/<id>/share`, `<id>/share/revoke` | Create or get the share link, and revoke it                                                               |
| `GET /api/v1/library/<id>/compare?with=<id>`           | Compare with another design, or with an earlier version of this one                                       |
| `GET /api/v1/dna/<id>/DESIGN.md`                       | Design file for its owner, also `CLAUDE.md`, `AGENTS.md`, `CONTENT.md` and `shots/<file>`                 |
| `GET /api/v1/library/<id>/<file>`                      | `tokens.json`, `tokens.css`, `figma-tokens.zip`, `penpot-tokens.json`, `storybook.zip` or `brand-kit.zip` |
| `GET /api/v1/dna/<id>/GUIDELINES.md`                   | Brand guidelines, and `DEVELOPER.md` for developers. Also under a share link                              |
| `GET /api/v1/dna/<id>/<version>/shots/<file>`          | A screenshot of an earlier version                                                                        |
| `POST /api/v1/library/mashups/page`                    | A sample page of a mix, as `{"html":"..."}`; `?theme=light` or `dark`                                     |
| `GET /api/v1/dna/<id>/preview.html`                    | A sample page in the design; `?theme=light` or `dark`, worked out from its colors if not measured         |
| `GET /api/v1/dna/<id>/motion/replay.html`              | Rebuilt motion; also `motion.css`, `.js`, `.json`, `MOTION.md`, `scene.html`, `SCENE.md`                  |
| `GET /api/v1/share/<token>/DESIGN.md`                  | The same files through a share link, without a session                                                    |
| `POST /api/v1/share/<token>/mcp`                       | MCP server of a shared design (streamable HTTP, no sessions)                                              |

`STYLENOME_PUBLIC_URL` changes the address written into design links.

## Share links

`POST /api/v1/library/<id>/share` returns `{"createdAt","link","mcp"}`. It returns the active link when there is one. Under `/api/v1/share/<token>/` are the same files as under `/api/v1/dna/<id>/`, without a session. A revoked, unknown or deleted link answers `404`. In library responses, `share` is that object or `null`, and `link`, `thumbnail` and the other owner files are paths on the API.

## Comparing scans

`GET /api/v1/library/<id>/compare?with=<id|version>` compares a scan with another one of the same account, or with one of its own earlier versions. `versions` in the library response lists their ids, newest first. `previous` always means the result that the last rescan replaced. The response has `version: 1`, the two scans as `before` and `after`, `changes`, the number of `unchanged` tokens and `notes` on what makes the scans less comparable. Each change has `group`, `token`, `kind` (`changed`, `added` or `removed`), `before`, `after`, `drift`, `difference` and `evidence` for both sides. `visual` lists the screenshots that both scans have, with the share of the page that `changed` and up to twelve `regions` as fractions of the page. It compares blocks of color at the same position, so content that moved down counts as changed. It is missing when a scan was made before this was measured. The schema is `comparisonSchema` in `@stylenome/contracts`.

## Scheduled scans

A schedule runs while the API runs, and a scan that came due meanwhile starts soon after it is back. It keeps the design brief and never starts an AI model. `schedule` in the library response is `{"every","nextAt"}` or `null`, and `changes` counts the drifted tokens and changed screenshots of the latest rescan. The current result and up to nine earlier ones are kept, with their screenshots, so plan disk space for frequent scans of large sites.

## MCP access

`/api/v1/share/<token>/mcp` needs no session: the random token is the permission. It is stateless streamable HTTP. A request is refused with `403` when its `Origin` is not the web origin (`INVALID_ORIGIN`) or its `Host` is not the loopback address or the host of `STYLENOME_PUBLIC_URL` (`INVALID_HOST`). The route allows 600 requests a minute per client. `ask_design` and `plan_screen` need a configured model, run two at a time at most, and share a limit of 20 calls a minute; beyond it they return an error result.

The API counts uses of a share link by UTC day and tool name, plus reads of `DESIGN.md` and its copies under the share address. It keeps the 30 latest days with uses in the design record, and stores no address, client name, argument or prompt. In library responses, `usage` is `{"lastAt","days"}` or `null`, `stats` holds the counts of the finished scan or `null`, and `rescannedAt` is a time or `null`. Counts are saved a few seconds after a use and on shutdown, so a crash can lose the latest ones.

## Accounts

Both local and worker deployments use the same cookie endpoints under `/api/v1/auth`. Send the configured web `Origin` with every POST. Account identity comes from the verified cookie.

| Method and path              | Behavior                                                                                                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /register`             | Create an account and issue a session cookie. With [email](../email.md) on, leave out the password: the answer is `202`, and the address gets a link and a code for `/login`.                                  |
| `POST /login`                | Issue a session cookie. Send `email` with a `password`, or with the `token` or the `code` from an email. The eleventh active login evicts the oldest session for that account.                                 |
| `POST /link`                 | Email a one-time login link and code to an address that has an account. The answer is `202` for every address.                                                                                                 |
| `POST /clerk`                | Log in with Clerk's session `token` after [Google or GitHub](../social-login.md). With `signup`, an unknown address gets an account.                                                                           |
| `POST /forgot`               | Email a link to an address that has an account. The answer is `202` for every address.                                                                                                                         |
| `POST /password`             | Set a password with the `email` and `token` of an emailed link. Issues a session cookie and ends every other session. A used or expired link returns `410`.                                                    |
| `GET /session`               | Read the current account, with a null email when signed out. `mail` is true when the server sends email, and `full` when it takes no more accounts. `maxPages` is the most pages of a scan on a shared server. |
| `POST /onboarded`            | End the introduction of a new account. Until then, `/session` has `onboarding: true`.                                                                                                                          |
| `GET /sessions`              | List your active sessions newest first. Each record contains an opaque `id`, `current`, and UTC timestamps `createdAt` and `expiresAt`.                                                                        |
| `POST /sessions/<id>/revoke` | End one other session. Unknown, expired and other accounts' IDs return 404. The current session returns 409.                                                                                                   |
| `POST /logout`               | End this session and clear its cookie.                                                                                                                                                                         |
| `POST /logout-all`           | End all active sessions for this account and clear this browser's cookie.                                                                                                                                      |
| `POST /delete`               | Delete the account with its designs, files, page scans, bookmarks, share links and sessions. Needs the session and a `password` or an emailed `code`.                                                          |

`/link`, `/forgot` and `/password` exist only with email on, and `/clerk` only with Clerk's keys. `/session` then has `clerk`, its public key. New passwords have 12 to 200 characters, and shorter ones from earlier versions still work. Listing sessions, ending another session and logging out everywhere require a valid session. Revocation takes effect on subsequent requests and survives restarts. [Share links](#share-links) grant separate access and remain valid until revoked or the design is deleted.

On a server with [open sign-up](../deployment/caddy.md#let-anyone-sign-up), every project and scan route needs a session too. Limits answer with `429` (`SCAN_LIMIT` while a scan of the account runs, `DAILY_LIMIT`), `409` (`DESIGN_LIMIT`, `REPEAT_LIMIT`) or `503` (`SERVER_BUSY`, `SERVER_FULL`). A higher `maxPages` is lowered to the limit, and a waiting scan has `ahead`, the number of scans that start before it.

Five failed logins for an email lock it for five minutes (`429 TOO_MANY_ATTEMPTS`), and every route that sends an email or checks a proof is limited to 10 requests a minute per client. On a shared server, those that send an email allow 10 an hour. An emailed code stops working after five wrong tries. The session cookie is `HttpOnly` and `SameSite=Strict`, and also `Secure` when `STYLENOME_PUBLIC_URL` is HTTPS. Signed sessions survive restarts for up to seven days. Logout removes the token hash from the local allowlist. On a server the web origin determines the Secure flag, and only the first signup gets an account unless sign-up is open. Auth responses are sent with `Cache-Control: no-store`. Every non-safe request must carry the web origin.

To test the MCP route by hand, see "MCP server" in the README.

List endpoints accept `limit` and `offset`. The error envelope includes `code`, `message`, and `requestId`. While the API is away, Nginx answers for it in the same form with `502` or `504` and the code `UNAVAILABLE`. That `requestId` is the `id` in the gateway's log. Fetch `GET /api/v1/openapi.json` from the running API for its route and input schema.
