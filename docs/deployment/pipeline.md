# Private VPS releases

This setup runs one operator on a Linux VPS with Docker Compose v2, Bash, flock, curl and SSH. The worker accepts only the bundled fixture, and [its network isolation](isolation.md) is checked before each release. Keep the operator ports private. The API reads artifacts from a read-only volume. PostgreSQL and pg-boss own scan state and job delivery.

## Start locally

```sh
docker compose -f compose.yml -f compose.vps.yml up -d --build --wait
curl -fsS http://127.0.0.1:8080/ready
```

Use http://127.0.0.1:8080/signup through an SSH tunnel on a trusted machine. Run `ssh -N -L 8080:127.0.0.1:8080 user@your-vps` on the client. Use the exact address above for origin checks. Nginx compresses text, caches fingerprinted assets in browsers and forwards API calls over the same origin. Access the app through port 8080 when this override is active.

The first signup claims the installation. Do this before giving anyone else shell access. Back up the auth, artifacts and PostgreSQL volumes together. Preserve file permissions and encrypt backups. Each installation supports one API writer. Tokens expire after seven days, with ten active sessions per account. Signing keys and token hashes live in `operator/sessions.json` on the auth volume. For emergency revocation stop the API, remove only this session file and start the API again. Restoring an old session file can revive a revoked session. Keep accounts.json intact.

## Enable GitHub Actions delivery

1. Provision a dedicated SSH deployment user with Docker access. Treat this account as privileged. Create `~/stylenome/.env` outside the release directories with mode 600. Set `POSTGRES_PASSWORD` to a unique URL-safe value of at least 24 characters. Preserve any existing database password when migrating. The deployment script validates the password format.
2. Create a protected GitHub environment named `production` for main. Add `VPS_USER`, `VPS_HOST`, `VPS_SSH_KEY` and `VPS_KNOWN_HOSTS` as environment secrets. Use a dedicated deploy key and the SSH host key verified through the VPS console. The workflow uses port 22.
3. Set repository variable `DEPLOY_VPS=true`. A push to main must pass the checks and Compose smoke test before deployment. Pull requests cannot run the deployment job. Disable delivery by removing the variable.
4. The workflow archives the tested revision and builds on the host. Each release uses the same named volumes and project name. Only successful releases replace `~/stylenome/current`. Service replacement can cause downtime. For manual rollback run `bash ~/stylenome/releases/RELEASE_ID/infrastructure/deploy/release.sh` with the previous release ID. Keep the last working release and its backup. Rollback rebuilds application images and leaves migrations in place. Use backward-compatible migrations. Restore a backup separately if data recovery is required.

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

The DNA analyzer uses a typed array for median spacing by default. For a local site-analysis run, install Rust, then run `rustup target add wasm32-unknown-unknown` followed by `bun run build:wasm`. Set `STYLENOME_WASM=1` in the shell before `bun run dev:local`. Restart the API after changing the module. Only sample sets of 512 through 65,536 values use the compiled kernel. Smaller and larger samples use TypeScript. An explicitly enabled kernel must exist. Test both paths with `bun run vitest run tests/unit/median.test.ts` with the variable unset and then set to 1. No production speedup is assumed. The fixture-only Docker stack does not run site analysis.
