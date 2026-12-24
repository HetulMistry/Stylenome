# Local Compose deployment

The Compose stack uses Bun, Node.js, PostgreSQL, MongoDB, Redis and filesystem volumes. The README lists [every container and image](../../README.md#containers-and-images). The `migrate` service applies new SQL migrations and the API initializes the pg-boss schema. Preserve the PostgreSQL, MongoDB, auth and artifact volumes when restarting or backing up. Compose binds both HTTP ports to loopback and the databases are reachable only on internal networks.

To run local mode with your own `./data` in containers, use `bun run stack:up` instead, as described in the [README](../../README.md#everything-in-docker-on-this-computer).

Chromium requires a sandbox-capable host. The scanner uses the [seccomp profile](../../infrastructure/docker/chromium-seccomp.json) that Playwright publishes for this. If the worker reports sandbox errors when it scans the fixture, set the same profile on it in a Compose override. The same host sandbox requirements apply to Linux development and CI.

Register the single operator on the private signup page. Public websites are read by the [isolated scanner](isolation.md). See [private releases](pipeline.md) for Nginx and CI deployment, and [Caddy](caddy.md) for a public domain.
