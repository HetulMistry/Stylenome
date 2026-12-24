# Private VPS releases

This setup runs one operator on a Linux VPS with Docker Compose with [`!reset` support](https://docs.docker.com/reference/compose-file/merge/#reset-value), Bash, flock, curl and SSH. The worker accepts only the bundled fixture. [CI](../../.github/workflows/ci.yml) checks [worker network isolation](isolation.md). Choose a commit that passed CI for manual deployment. The API reads artifacts from a read-only volume. PostgreSQL and pg-boss own scan state and job delivery.

## Share a VPS with other projects

The [base stack](../../compose.yml) and [VPS override](../../compose.vps.yml) containerize the complete server runtime. A fresh host needs no system Node.js, Bun, Chromium, PostgreSQL or Redis installation. Keep the deployment script's Compose project name `stylenome` so upgrades reuse the correct volumes.

| Service                      | Host access                                                     | State                                                                        |
| ---------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Nginx gateway                | Loopback 8080 for the operator and 8081 for the limited preview | Read-only [routing configuration](../../infrastructure/nginx/stylenome.conf) |
| Astro web and Fastify API    | Internal ports 3000 and 4000 via Nginx                          | API writes the auth volume and reads artifacts                               |
| Worker                       | Internal backend network only                                   | Writes artifacts with sandboxed Chromium                                     |
| PostgreSQL and migration job | Internal backend network only                                   | PostgreSQL volume holds scan records and pg-boss jobs                        |

**One public reverse proxy is enough.** Keep the bundled Nginx gateway private. For other projects with public domains, choose either a shared Nginx instance or [Caddy with automatic HTTPS](https://caddyserver.com/docs/automatic-https) to own ports 80 and 443. A private-only VPS needs neither public listener. Never route a public hostname to Stylenome's operator ports. Port 8081 is reserved for the [temporary authenticated preview](#optional-landing-preview).

- Give each project its own [Compose project name and networks](https://docs.docker.com/compose/how-tos/networking/), credentials, volumes and backup location. Reserve loopback ports 8080 and 8081. Base Compose and the first alpha also publish 3000 and 4000 on loopback. Keep those available if you need to roll back to that version.
- Keep public proxies off Stylenome's networks. [Loopback bindings](https://docs.docker.com/engine/network/port-publishing/) still allow local processes to connect. Keep Docker current, restrict shell and Docker access, and use a separate host for untrusted workloads.
- Start with one worker. Its limits are 2 CPUs, 2 GiB of memory and 256 processes. Measure a scan while the other projects are busy. Leave capacity for PostgreSQL, image builds and growing artifacts. A host failure affects every project.

Inspect the deployment from the active release directory after activation. The first command lists published ports. The [gateway checks](../../infrastructure/deploy/check.sh) require HTTP 200 for readiness, the web page, the session endpoint and the preview page. An anonymous project request must return 401. Both the session and project endpoints must return 404 on the preview port. Redirects fail the check.

```bash
cd ~/stylenome/current
docker compose -p stylenome --env-file "$HOME/stylenome/.env" -f compose.yml -f compose.vps.yml ps
bash infrastructure/deploy/check.sh
```

## Start locally

```sh
docker compose -f compose.yml -f compose.vps.yml up -d --build --wait
curl -fsS http://127.0.0.1:8080/ready
```

Use http://127.0.0.1:8080/signup through an SSH tunnel on a trusted machine. Run `ssh -N -L 8080:127.0.0.1:8080 user@your-vps` on the client. Use the exact address above for origin checks. Nginx compresses text, caches fingerprinted assets in browsers and forwards API calls over the same origin. Access the app through port 8080 when this override is active.

The first signup claims the installation. Do this before giving anyone else shell access. Back up the auth, artifacts and PostgreSQL volumes together. Preserve file permissions and encrypt backups. Each installation supports one API writer. Tokens expire after seven days, with ten active sessions per account. Signing keys and token hashes live in `operator/sessions.json` on the auth volume. For emergency revocation stop the API, remove only this session file and start the API again. Restoring an old session file can revive a revoked session. Keep accounts.json intact.

## Deploy a tagged alpha on one server

Use this path for a private installation when you want to choose each revision. Leave `DEPLOY_VPS` unset. Bun workspaces and Turborepo organize the source and build. Compose runs the web app, API, worker, PostgreSQL and Nginx on one host. The migration container runs before the API starts. The images build from the repository, so the server needs no GitHub Packages token.

Follow the [VPS setup](vps-private.md) through Docker installation. Install Git and clone `https://github.com/HetulMistry/Stylenome.git` on the server. As the deploy user, create `~/stylenome/.env` as described in step 1 below. From the clone, run the following in Bash. Use a fresh release directory for each tag.

```bash
set -euo pipefail
tag=v0.1.0-alpha.1
git fetch origin "refs/tags/$tag:refs/tags/$tag"
git show --no-patch "$tag"
release="$HOME/stylenome/releases/$tag"
mkdir -p "$HOME/stylenome/releases"
mkdir "$release"
git archive "$tag" | tar -xf - -C "$release"
bash "$release/infrastructure/deploy/release.sh"
curl -fsS http://127.0.0.1:8080/ready
```

Connect through the SSH tunnel above, claim the account and run a fixture scan. Check that the report opens and an export downloads. If Chromium fails to start, inspect `docker compose -p stylenome logs worker` and keep sandboxing enabled. Before upgrading, test a restore of the database, auth and artifacts on an isolated host. Monitor free disk space, worker failures and gateway readiness. A single host can go offline during updates or host failure.

## Enable GitHub Actions delivery

1. Provision a dedicated SSH deployment user with Docker access. Treat this account as privileged. Create `~/stylenome/.env` outside the release directories with mode 600. Set `POSTGRES_PASSWORD` to a unique URL-safe value of at least 24 characters. Preserve any existing database password when migrating. The deployment script validates the password format.
2. Create a protected GitHub environment named `production` for main. Add `VPS_USER`, `VPS_HOST`, `VPS_SSH_KEY` and `VPS_KNOWN_HOSTS` as environment secrets. Use a dedicated deploy key and the SSH host key verified through the VPS console. The workflow uses port 22.
3. Set repository variable `DEPLOY_VPS=true`. A push to main must pass the checks and Compose smoke test before deployment. Pull requests cannot run the deployment job. Disable delivery by removing the variable.
4. The workflow archives the tested revision and builds on the host. Each release uses the same named volumes and project name. Only successful releases replace `~/stylenome/current`. Service replacement can cause downtime. For manual rollback run `bash ~/stylenome/releases/RELEASE_ID/infrastructure/deploy/release.sh` with the previous release ID. Keep the last working release and its backup. Rollback rebuilds application images and leaves migrations in place. Use backward-compatible migrations. Restore a backup separately if data recovery is required.

The release script runs the gateway checks before switching `current`. If startup, a probe or the symlink update fails, it attempts to reactivate the previous release and reports failure even if recovery succeeds. The first installation has no fallback. Inspect the failing release's Compose logs before retrying. Releases predating the gateway script, including `v0.1.0-alpha.1`, use their original checks.

Run `bash tests/deployment/release.sh` from the repository root on Linux to exercise promotion and rollback with simulated Docker and HTTP responses in a temporary home. CI also runs the probes against the live test stack.

## Delivery and operations plan

These are separate decisions. A green build permits review, a deployment changes the running server, and a release identifies a version users can retrieve.

| Stage                              | In place                                                                                                                                                                                                                                    | Next verification                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integration and continuous testing | [CI](../../.github/workflows/ci.yml) runs on pushes and pull requests. It checks formatting, dependencies, WASM parity, lint, types, builds, unit, security, integration and browser tests, worker isolation and the private Compose stack. | Require successful checks before promotion. Exercise migration from a previous alpha with disposable fixture data.                                                                                                                                                        |
| Security                           | [Security](../../.github/workflows/security.yml) runs dependency, security and secret checks on pull requests and weekly.                                                                                                                   | Add secret scanning for direct main pushes, scan production images and record their digests and dependency inventories.                                                                                                                                                   |
| Delivery                           | The alpha can be installed by tag. Opt-in deployment rebuilds the tested source on the host and checks readiness, the web page and the session endpoint.                                                                                    | Rehearse a failed rollout on a separate staging host. Promote the same tested images by digest once builds are reproducible.                                                                                                                                              |
| Releases                           | [Package publication](../github-packages.md#manual-release) requires manual confirmation. [Version tags](../../CONTRIBUTING.md#release-tags) identify the source.                                                                           | Create a [GitHub Release](https://github.com/HetulMistry/Stylenome/releases) for each application milestone. Mark alphas, betas and release candidates as prereleases. Include the tested SHA, CI link, upgrade notes and known limits. Link library versions separately. |
| Monitoring and recovery            | Compose health checks and the release script detect startup failures. Application rollback retains migrations.                                                                                                                              | Add ongoing alerts and scheduled encrypted backups. Rehearse restoration before enabling unattended deployment.                                                                                                                                                           |
| Feedback and improvement           | Operators can inspect service logs and report issues.                                                                                                                                                                                       | Review failures after each alpha. Turn reproducible defects into controlled regression fixtures. Track time to recover and failed deployments without sending scan data or enabling telemetry.                                                                            |

### Authentication and security priorities

1. Keep one API writer. Test first signup, failed login throttling, exact-origin checks, expiry, logout and revocation across restarts. Verify development credentials are unavailable in production. Test restoring an old backup without reactivating revoked sessions. Follow the [session recovery procedure](#start-locally) and [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
2. Before considering additional users, test authorization on each project, artifact, export and MCP endpoint. The current API sees the gateway address. Before relying on per-client limits, restrict [Fastify proxy trust](https://fastify.dev/docs/latest/Reference/Server/#trustproxy) to the intended gateway and test that client-supplied forwarding headers cannot change the result.
3. Follow [ADR 0015](../adr/0015-redis.md) before scaling out. Move file-backed accounts, sessions and library state to transactional storage first. Measure PostgreSQL-backed shared rate limits and failed-login counters under concurrent load. Consider optional Redis only if these counters cause measurable contention. Keep scan creation and pg-boss enqueue in one transaction.

### Operational checks to add

Monitor readiness from inside the host, age of the oldest queued job, failed scans, worker restarts, disk space and the last successful backup. A healthy API alone cannot demonstrate that a worker finishes jobs. Use a controlled fixture scan for that check. Keep credentials, URLs and captured content out of alerts.

Record the active SHA and backup time before an upgrade. Restore PostgreSQL, auth and artifacts together on an isolated host and verify login, a saved report and an export. Record elapsed recovery time and the latest recovered scan. Agree on acceptable downtime and data loss before automating promotion.

## Optional landing preview

Port 8081 serves only the landing page, icon and compiled assets. It strips cookies and authorization headers. The preview cannot sign in or scan. To share this page temporarily through ngrok, configure your own ngrok agent and create a private policy file outside the repository at `~/stylenome/preview.yml` with mode 600. Replace the example password with a new random secret before starting the tunnel.

```yaml
on_http_request:
  - actions:
      - type: basic-auth
        config:
          credentials:
            - "preview:REPLACE_WITH_A_UNIQUE_RANDOM_PASSWORD"
          enforce: true
```

Run `ngrok http http://127.0.0.1:8081 --traffic-policy-file ~/stylenome/preview.yml` on the VPS. Confirm the public URL requires credentials and that /api/v1/auth/session returns 404 after authentication. Stop the agent when done. Preview requests traverse ngrok. Never tunnel ports 3000, 4000 or 8080 publicly.

## Optional Rust and WebAssembly path

The DNA analyzer uses a typed array for median spacing by default. With Rust installed, run `rustup target add wasm32-unknown-unknown` once and `bun run dev:wasm` to build and activate the optional kernel. See [spacing benchmarks and rollback](../wasm.md). The fixture-only Docker stack does not run site analysis.
