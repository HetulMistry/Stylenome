# Security

The initialization targets one local operator. Keep the web and API bound to loopback and avoid reverse-proxy exposure until authentication, authorization, and workspace isolation are implemented. CORS restricts browser origins and does not authenticate requests.

The CLI `scan` command, the worker, and the default API accept only the bundled fixture URL. For them, Chromium runs in a fresh offline context with page JavaScript and service workers disabled. In-memory routes serve the fixture and its SVG. Other requests are aborted. The worker uses the Chromium sandbox, runs as a non-root container process, joins an internal Compose network, and has no mounted container runtime socket.

Local mode (`pnpm dev:local`) scans public pages. It always binds to loopback. Each account sees only its own saved designs. Design files and their screenshots are readable without login by anyone who knows their random link, so that coding agents can fetch them. Starting a single-page scan and opening one by its ID also need no login. Sign-up is open to anyone who can reach the API, so none of this is a substitute for the authorization required before network exposure. Passwords are hashed with scrypt, session cookies are HTTP-only and same-site, and state-changing account and library requests must come from the configured web origin. Outside `NODE_ENV=production` a published test login exists unless `STYLENOME_DEV_LOGIN=false`. A filtering proxy is Chromium's only network route. For every navigation, redirect, and subresource, the proxy resolves the host, rejects non-public addresses and non-standard ports, and connects to the address it checked, which prevents DNS rebinding. Each scan has a connection and byte budget; the full-text crawl has a larger one (4 GiB). Service workers, downloads, and non-GET requests are disabled. `tests/security/egress.test.ts` and `tests/integration/public-page.test.ts` verify these controls.

The single-page scan, the website scan and the CLI `scrape` command run page JavaScript, because many sites render nothing without it. Because scripts can open connections that ignore an HTTP proxy, Chromium is also started with its own name resolution disabled and WebRTC limited to proxied traffic, QUIC is off, WebRTC and WebTransport are removed from pages, and WebSockets are closed. `tests/security/site-egress.test.ts` checks that a hostile page cannot reach a local service. Running scripts enlarges the browser's attack surface, so keep Chromium current and the sandbox enabled.

The full-text crawl saves page text and HTML as written, without the stripping described below. Treat those files as untrusted, and open saved HTML only in a tool that does not run it.

Text taken from scanned sites ends up in files that coding agents read. It is stripped of Markdown and control characters, shortened, and labelled as sample data, which lowers but does not remove the risk of prompt injection. Review a design file from an untrusted site before handing it to an agent with access to your machine.

Before the worker accepts external targets, add an egress policy for its container and isolated processing of downloaded content. Treat extracted content as untrusted data.

Storage uses generated flat keys, bounded payloads, and atomic writes. Keep the artifact directory writable only by the service account. The API exposes artifact metadata and keys. Operators access artifact contents directly through local storage.

Please report suspected vulnerabilities privately to the repository maintainer using GitHub private vulnerability reporting when available.
