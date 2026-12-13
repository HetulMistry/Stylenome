# Local Compose deployment

The Compose stack uses Node.js, PostgreSQL, and a filesystem volume. The `migrate` service applies new SQL migrations and the API initializes the pg-boss schema. Preserve the PostgreSQL and artifact volumes when restarting or backing up. Compose binds both HTTP ports to loopback and PostgreSQL is reachable only on the internal network.

Chromium requires a sandbox-capable host. If Docker’s default policy blocks unprivileged user namespaces, configure a Docker seccomp profile that supports Chromium user namespaces using the [Playwright configuration guidance](https://playwright.dev/docs/docker#crawling-and-scraping) and set it on the worker via a Compose override. The same host sandbox requirements apply to Linux development and CI.
