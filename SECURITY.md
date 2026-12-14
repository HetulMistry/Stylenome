# Security

The initialization targets one local operator. Keep the web and API bound to loopback and avoid reverse-proxy exposure until authentication, authorization, and workspace isolation are implemented. CORS restricts browser origins and does not authenticate requests.

The CLI, the worker, and the default API accept only the bundled fixture URL. For them, Chromium runs in a fresh offline context with page JavaScript and service workers disabled. In-memory routes serve the fixture and its SVG. Other requests are aborted. The worker uses the Chromium sandbox, runs as a non-root container process, joins an internal Compose network, and has no mounted container runtime socket.

Local mode (`pnpm dev:local`) scans public pages. It always binds to loopback. Its single local account protects the dashboard and the project and scan listings. Starting a scan and opening a scan by its ID need no login, so this is not a substitute for the authorization required before network exposure. Passwords are hashed with scrypt, session cookies are HTTP-only and same-site, and login requests must come from the configured web origin. A filtering proxy is Chromium's only network route. For every navigation, redirect, and subresource, the proxy resolves the host, rejects non-public addresses and non-standard ports, and connects to the address it checked, which prevents DNS rebinding. Each scan has a connection and byte budget. Page JavaScript, service workers, downloads, and non-GET requests are disabled. `tests/security/egress.test.ts` and `tests/integration/public-page.test.ts` verify these controls.

Before the worker accepts external targets, add an egress policy for its container and isolated processing of downloaded content. Treat extracted content as untrusted data.

Storage uses generated flat keys, bounded payloads, and atomic writes. Keep the artifact directory writable only by the service account. The API exposes artifact metadata and keys. Operators access artifact contents directly through local storage.

Please report suspected vulnerabilities privately to the repository maintainer using GitHub private vulnerability reporting when available.
