# Private VPS releases

This setup runs one operator on a Linux VPS with Docker Compose with [`!reset` support](https://docs.docker.com/reference/compose-file/merge/#reset-value), Bash, flock, curl and SSH. Public websites are read by an isolated scanner. [CI](../../.github/workflows/ci.yml) checks [its network isolation](isolation.md). Choose a commit that passed CI for manual deployment. The API reads artifacts from a read-only volume. PostgreSQL and pg-boss own scan state and job delivery.

## Share a VPS with other projects

The [base stack](../../compose.yml) and [VPS override](../../compose.vps.yml) containerize the complete server runtime. A fresh host needs no system Node.js, Bun, Chromium, PostgreSQL or Redis installation. The README lists [every container and image](../../README.md#containers-and-images). Keep the deployment script's Compose project name `stylenome` so upgrades reuse the correct volumes.

| Service                      | Host access                                                     | State                                                                        |
| ---------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Nginx gateway                | Loopback 8080 for the operator and 8081 for the limited preview | Read-only [routing configuration](../../infrastructure/nginx/stylenome.conf) |
| Astro web and Fastify API    | Internal ports 3000 and 4000 via Nginx                          | API imports an earlier account from the auth volume and reads artifacts      |
| Worker                       | Internal networks only                                          | Runs single-page jobs and writes artifacts                                   |
| Scanner                      | Internal networks only                                          | Reads public pages with sandboxed Chromium, keeps nothing                    |
| Egress gateway               | The scanner's network and its own outbound network              | None                                                                         |
| MongoDB                      | Internal network shared only with the API and Redis             | Volume holds the files of saved designs                                      |
| OmniRoute, optional          | Loopback 20128                                                  | Volume holds provider logins. See [OmniRoute](../omniroute.md#on-a-vps)      |
| PostgreSQL and migration job | Internal backend network only                                   | PostgreSQL volume holds accounts, sessions, scan records and pg-boss jobs    |
| Redis                        | Internal network shared only with the API and MongoDB           | Request and login counts in memory, lost on restart                          |

**One public reverse proxy is enough.** Keep the bundled Nginx ports private. [A shared Caddy](caddy.md) owns ports 80 and 443, gets HTTPS certificates and sends each domain to its project. A private-only VPS needs neither public listener. Never route a public hostname to Stylenome's operator ports. Port 8081 is reserved for the [temporary authenticated preview](#optional-landing-preview).

- Give each project its own [Compose project name and networks](https://docs.docker.com/compose/how-tos/networking/), credentials, volumes and backup location. Reserve loopback ports 8080 and 8081. Base Compose and the first alpha also publish 3000 and 4000 on loopback. Keep those available if you need to roll back to that version.
- Only Nginx joins Caddy's `edge` network. Keep every other container off it. [Loopback bindings](https://docs.docker.com/engine/network/port-publishing/) still allow local processes to connect. Keep Docker current, restrict shell and Docker access, and use a separate host for untrusted workloads.
- Start with one worker. The worker may use 2 CPUs and 2 GiB of memory, and the scanner 2 CPUs and 3 GiB. Use a server with 8 GB, and a CPU with AVX for MongoDB. Measure a scan while the other projects are busy. Leave capacity for PostgreSQL, image builds and growing artifacts. A host failure affects every project.

Inspect the deployment from the active release directory after activation. The first command lists published ports. The [gateway checks](../../infrastructure/deploy/check.sh) require HTTP 200 for readiness, the web page, the session endpoint and the preview page. Anonymous requests for projects and the active session list must return 401. All three API endpoints must return 404 on the preview port. Redirects fail the check.

```bash
cd ~/stylenome/current
docker compose -p stylenome --env-file "$HOME/stylenome/.env" -f compose.yml -f compose.vps.yml ps
bash infrastructure/deploy/check.sh
```

Compose waits for the worker’s loopback-only readiness probe on port 4101. Each scan consumer and the dead-letter consumer must poll PostgreSQL successfully. Idle consumers become stale after 30 seconds. A busy consumer gets the 120-second job limit plus 10 seconds. Inspect `docker compose ps` and worker logs for unhealthy containers. Docker health status alone does not restart a running process. CI also verifies that a bundled fixture completes and writes its artifacts.

## Start locally

```sh
docker compose -f compose.yml -f compose.vps.yml up -d --build --wait
curl -fsS http://127.0.0.1:8080/ready
```

Use http://127.0.0.1:8080/signup through an SSH tunnel on a trusted machine. Run `ssh -N -L 8080:127.0.0.1:8080 user@your-vps` on the client. Use the exact address above for origin checks. Nginx compresses text, caches fingerprinted assets in browsers and forwards API calls over the same origin. Access the app through port 8080 when this override is active.

The first signup claims the installation. Do this before giving anyone else shell access. Back up the auth, artifacts, PostgreSQL and MongoDB volumes together. Preserve file permissions and encrypt backups. Each installation supports one API writer. Tokens expire after seven days, with ten active sessions per account. Accounts, signing keys and token hashes live in PostgreSQL. Upgrading from a version that kept them on the auth volume imports the account at the first start and ends its sessions.

## Reset sessions after a restore

For the scheduled VPS backup, follow [encrypted backups and recovery](backups.md). Its restore script runs this reset automatically in a new project. Use the manual procedure below for other restores.

Restoring PostgreSQL can reactivate old cookies. Keep ingress closed and the API stopped during recovery. Restore matching PostgreSQL, MongoDB, auth and artifact backups on an isolated host. Use the matching release with the accounts migration applied. Run the following from its directory before serving traffic. The same reset works for emergency revocation on an existing installation.

```bash
set -euo pipefail
stack=(docker compose -p stylenome --env-file "$HOME/stylenome/.env" -f compose.yml -f compose.vps.yml)
if grep -Eq '^STYLENOME_DOMAIN=.' "$HOME/stylenome/.env"; then
  stack+=(-f compose.domain.yml)
fi
"${stack[@]}" stop gateway api worker
"${stack[@]}" up -d --wait postgres
"${stack[@]}" run --rm --no-deps --build migrate node /app/packages/database/dist/reset-sessions.js operator
```

The command takes the API writer lock, rotates the signing key and clears active sessions for `operator` in one transaction. An active writer or unknown installation stops the reset. Leave ingress closed on failure. For database-backed local mode use the installation name `local`. For file mode, remove only the restored `sessions.json` in that account directory with the API stopped. Do this for legacy account files before rolling back to a file-backed release.

After a successful reset, start the stack privately with `"${stack[@]}" up -d --build --wait`. Run `bash infrastructure/deploy/check.sh`, verify that an old browser session needs a new login, and check a saved report and export. Review restored share links separately before reopening ingress. Session reset does not revoke them.

## Deploy a tagged release on one server

Use this path for a private installation when you want to choose each revision. Leave `DEPLOY_VPS` unset. Bun workspaces and Turborepo organize the source and build. Compose runs the web app, API, worker, PostgreSQL and Nginx on one host. The migration container runs before the API starts. The images build from the repository, so the server needs no GitHub Packages token.

Follow the [VPS setup](vps-private.md) through Docker installation. Install Git and clone `https://github.com/HetulMistry/Stylenome.git` on the server. As the deploy user, create `~/stylenome/.env` as described in step 1 below. From the clone, run the following in Bash. Use a fresh release directory for each tag.

```bash
set -euo pipefail
tag=v1.0.0-beta.2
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
3. Set repository variable `DEPLOY_VPS=true`. A push to main must pass the checks and Compose smoke test before deployment. Pull requests cannot run the deployment job. Disable delivery by removing the variable. Set `PUBLIC_STYLENOME_SITE_URL` to your public address to link each deployment on GitHub to the site. Set `STYLENOME_OPEN_SIGNUP=1` to [let anyone sign up](caddy.md#let-anyone-sign-up).
4. The workflow archives the tested revision and builds on the host. Each release uses the same named volumes and project name. Only successful releases replace `~/stylenome/current`. The script replaces one part after another: the scanner, the API with the web app, the worker, and Nginx last. The API is away for a few seconds. Meanwhile Nginx shows [an error page](../../apps/web/app/50x.html) that opens the site once it is back. For manual rollback run `bash ~/stylenome/releases/RELEASE_ID/infrastructure/deploy/release.sh` with the previous release ID. Keep the last working release and its backup. Rollback rebuilds application images and leaves migrations in place. Use backward-compatible migrations. A release from before [email](../email.md) support refuses passwords set after the upgrade, but open sessions keep working. Restore a backup separately if data recovery is required.

The release script runs the gateway checks before switching `current`. If startup, a probe or the symlink update fails, it attempts to reactivate the previous release and reports failure even if recovery succeeds. The first installation has no fallback. Inspect the failing release's Compose logs before retrying. Releases predating the gateway script, including `v0.1.0-alpha.1`, use their original checks.

### Upgrade from 0.1.0-alpha.1

The migrations only add tables and a column. Accounts, projects, scans and their files stay. Sessions do not carry over, so sign in again after the upgrade. This was checked on a disposable stack in December 2026: an alpha.1 installation with an account and a scan was upgraded, rolled back to alpha.1 on the migrated database, and upgraded again. The account and the scan opened each time. Designs made after the upgrade are invisible to alpha.1.

Run `bash tests/deployment/release.sh` from the repository root on Linux to exercise promotion and rollback with simulated Docker and HTTP responses in a temporary home. CI also runs the probes against the live test stack.

## Delivery and operations plan

These are separate decisions. A green build permits review, a deployment changes the running server, and a release identifies a version users can retrieve.

| Stage                              | In place                                                                                                                                                                                                                                    | Next verification                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integration and continuous testing | [CI](../../.github/workflows/ci.yml) runs on pushes and pull requests. It checks formatting, dependencies, WASM parity, lint, types, builds, unit, security, integration and browser tests, worker isolation and the private Compose stack. | Require successful checks before promotion. Exercise migration from a previous alpha with disposable fixture data.                                                                                                                                                        |
| Security                           | [Security](../../.github/workflows/security.yml) runs dependency, security and secret checks on pull requests and weekly. Pushes to main also run the secret scan.                                                                          | Scan production images and record their digests and dependency inventories.                                                                                                                                                                                               |
| Delivery                           | A release can be installed by tag. Opt-in deployment rebuilds the tested source on the host and checks readiness, the web page and the session endpoint.                                                                                    | Rehearse a failed rollout on a separate staging host. Promote the same tested images by digest once builds are reproducible.                                                                                                                                              |
| Releases                           | [Package publication](../github-packages.md#manual-release) requires manual confirmation. [Version tags](../../CONTRIBUTING.md#release-tags) identify the source.                                                                           | Create a [GitHub Release](https://github.com/HetulMistry/Stylenome/releases) for each application milestone. Mark alphas, betas and release candidates as prereleases. Include the tested SHA, CI link, upgrade notes and known limits. Link library versions separately. |
| Monitoring and recovery            | Compose health checks and the release script detect startup failures. Rollback retains migrations. A [nightly encrypted backup](backups.md) is available. CI rehearses recovery.                                                            | Monitor backup age, test off-host copies and measure real recovery time before unattended deployment.                                                                                                                                                                     |
| Feedback and improvement           | Operators can inspect service logs and report issues.                                                                                                                                                                                       | Review failures after each release. Turn reproducible defects into controlled regression fixtures. Track time to recover and failed deployments without sending scan data or enabling telemetry.                                                                          |

### Authentication and security priorities

1. Keep one API writer. Test first signup, failed login throttling, exact-origin checks, expiry, logout and revocation across restarts. Verify development credentials are unavailable in production. Test restoring an old backup without reactivating revoked sessions. Follow the [session recovery procedure](#reset-sessions-after-a-restore) and [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
2. Before considering additional users, test authorization on each project, artifact, export and MCP endpoint. Nginx reports the client address, and the API believes only that one hop, so request limits apply per client behind Caddy.
3. Request and failed-login counts are shared in Redis, and accounts and sessions are in PostgreSQL. The API still keeps account and session state in memory, so follow the [limits in ADR 0016](../adr/0016-databases.md#limits) before scaling out. Keep scan creation and pg-boss enqueue in one transaction.

### Operational checks to add

Monitor readiness from inside the host, age of the oldest queued job, failed scans, worker restarts, disk space and the last successful backup. A healthy API alone cannot demonstrate that a worker finishes jobs. Use a controlled fixture scan for that check. Keep credentials, URLs and captured content out of alerts.

Record the active SHA and backup time before an upgrade. Restore PostgreSQL, MongoDB, auth and artifacts together on an isolated host and verify login, a saved report and an export. Record elapsed recovery time and the latest recovered scan. Agree on acceptable downtime and data loss before automating promotion.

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

The DNA analyzer uses a typed array for median spacing by default. With Rust installed, run `rustup target add wasm32-unknown-unknown` once and `bun run dev:wasm` to build and activate the optional kernel. See [spacing benchmarks and rollback](../wasm.md). The Docker images do not include it.
