# Local Compose deployment

The Compose stack uses Bun, Node.js, PostgreSQL, and filesystem volumes. The `migrate` service applies new SQL migrations and the API initializes the pg-boss schema. Preserve the PostgreSQL, auth and artifact volumes when restarting or backing up. Compose binds both HTTP ports to loopback and PostgreSQL is reachable only on the internal network.

Chromium requires a sandbox-capable host. If Docker’s default policy blocks unprivileged user namespaces, configure a Docker seccomp profile that supports Chromium user namespaces using the [Playwright configuration guidance](https://playwright.dev/docs/docker#crawling-and-scraping) and set it on the worker via a Compose override. The same host sandbox requirements apply to Linux development and CI.

Register the single operator on the private signup page before using the worker. The worker accepts only the bundled fixture. See [private releases](pipeline.md) for Nginx and CI deployment.
