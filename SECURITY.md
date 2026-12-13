# Security

The initialization targets one local operator. Keep the web and API bound to loopback and avoid reverse-proxy exposure until authentication, authorization, and workspace isolation are implemented. CORS restricts browser origins and does not authenticate requests.

The CLI and API accept only the bundled fixture URL. Chromium runs in a fresh offline context with page JavaScript and service workers disabled. In-memory routes serve the fixture and its SVG. Other requests are aborted. The worker uses the Chromium sandbox, runs as a non-root container process, joins an internal Compose network, and has no mounted container runtime socket.

URL normalization and DNS/IP validation are foundations for future use. Before supporting external targets, implement and verify destination enforcement at connection time for navigation, redirects, and subresources. Include rebinding protection, a worker egress policy, limits on request counts and bytes, and isolated processing of downloaded content. Treat extracted content as untrusted data.

Storage uses generated flat keys, bounded payloads, and atomic writes. Keep the artifact directory writable only by the service account. The API exposes artifact metadata and keys. Operators access artifact contents directly through local storage.

Please report suspected vulnerabilities privately to the repository maintainer using GitHub private vulnerability reporting when available.
