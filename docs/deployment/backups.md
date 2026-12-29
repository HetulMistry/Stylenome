# Encrypted backups and recovery

This procedure is for the single-operator Linux [VPS stack](pipeline.md). The scheduled job takes the same lock as a deployment. It stops the API, worker, PostgreSQL and MongoDB, archives the four named volumes, then restarts those containers and waits for health checks. **Nobody can log in or open a design while this runs.** Public pages stay up, and the app says that Stylenome is not answering. Large archives take longer. Schedule a maintenance window and measure it before enabling the timer. An in-progress scan can be interrupted.

The archive contains PostgreSQL (including accounts, sessions and pg-boss), MongoDB (including GridFS), auth files and scan artifacts. It excludes Redis counts, optional OmniRoute state, Caddy, source code and `.env`. Keep an independent protected copy of the release, database credentials and any optional service configuration you need. Physical backups require compatible database images and architecture. Record the exact image digests and application revision with your off-host copy. See the [PostgreSQL file backup guide](https://www.postgresql.org/docs/17/backup-file.html) and [MongoDB snapshot guide](https://www.mongodb.com/docs/manual/tutorial/backup-with-filesystem-snapshots/).

## Set up the timer

1. Install [age](https://github.com/FiloSottile/age) on the VPS and a trusted recovery machine. On the recovery machine, create a dedicated identity once. Keep the private file offline with a separate secure copy. Losing it makes the archives unusable.

   ```sh
   umask 077
   age-keygen -o stylenome.key
   age-keygen -y stylenome.key > backup.pub
   ```

2. Copy only `backup.pub` to `~/stylenome/backup.pub` on the VPS. Verify its contents against the recovery machine. As the deployment user, install the units from the active release and run a first backup during the maintenance window.

   ```bash
   cd ~/stylenome/current
   install -d -m 700 ~/.config/systemd/user ~/stylenome/backups
   install -m 600 infrastructure/deploy/stylenome-backup.{service,timer} ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user start stylenome-backup.service
   journalctl --user -u stylenome-backup.service -n 30
   bash infrastructure/deploy/check.sh
   ```

3. Copy the encrypted file to independent storage and complete the isolated restore below. Enable unattended scheduling only once this succeeds. The user manager must run while logged out. An administrator can enable lingering with `loginctl enable-linger USERNAME`.

   ```sh
   systemctl --user enable --now stylenome-backup.timer
   systemctl --user list-timers stylenome-backup.timer
   ```

The timer runs daily at **03:15 UTC** and catches up after a missed run. Edit the schedule before enabling it if catch-up downtime is unacceptable. Reinstall the units after changing them. Each run streams compressed data into age and publishes `~/stylenome/backups/UTC-RELEASE.tar.gz.age` only after the pipeline succeeds. A failed backup attempts to restart stopped services. If the host loses power or is forcibly terminated, inspect service health and any hidden partial files before retrying. A restart failure can leave a complete archive and a failed unit.

These are local copies. Monitor free space, the last successful run and the independently stored copy. No files are automatically pruned or uploaded. Keep multiple verified generations and set retention to fit the available space. Never rely on a backup kept only on the same VPS.

## Restore into a fresh project

Use a trusted, isolated recovery host with Docker Compose, the matching release and its API image. Verify the archive's provenance through your trusted backup inventory. Anyone with the public key can create a new encrypted file. Keep the recovery identity off the live VPS. Use the original database password from the protected configuration. The example reads it without putting it in shell history.

```bash
set -euo pipefail
read -rs -p 'Original database password: ' POSTGRES_PASSWORD
export POSTGRES_PASSWORD
export STYLENOME_RECOVERY_IMAGE=stylenome-api:latest  # Built from the matching release
project=stylenome-restore-$(date -u +%Y%m%d%H%M%S)
bash infrastructure/deploy/restore.sh /secure/backup.tar.gz.age /secure/stylenome.key "$project"
stack=(docker compose -p "$project" -f compose.yml -f compose.vps.yml -f infrastructure/deploy/recovery.yml)
"${stack[@]}" ps -a
```

The script authenticates the encrypted stream before creating resources, refuses an existing destination, restores the four volumes and runs the [offline session reset](pipeline.md#reset-sessions-after-a-restore). It leaves only the databases running. A failed restore can leave a partial project. Keep it offline and use a new name for a retry. No step replaces the active deployment.

For private validation, start only Redis and the API in the recovery project. No ports are published. The verifier logs in, reads the latest completed scan, checks its Markdown, token export and first screenshot if available, then logs out. Compare the returned scan ID, timestamp and digest with independent records. The verifier fails if there is no completed scan. Recheck credentials and previously shared links before any cutover. An old backup can restore earlier passwords and revoked shares. Session rotation invalidates old cookies only.

```bash
"${stack[@]}" up -d --wait --no-build --no-deps redis api
read -rp 'Operator email: ' email
read -rs -p 'Operator password: ' password
printf '%s\n' "$email" "$password" |
  "${stack[@]}" exec -T api node --input-type=module -e "$(cat infrastructure/deploy/verify-restore.mjs)"
unset email password
"${stack[@]}" stop
unset POSTGRES_PASSWORD
```

Record the backup timestamp, last recovered scan, time to restore, verification result and any lost work. Production cutover is a separate operator decision. Keep the source and backup intact until recovery is verified.

## Rehearse with synthetic data

Run from the repository root with Bun, Node, Bash, Docker Compose, age and installed workspace dependencies. CI also runs this after building the private stack.

```sh
docker compose -f compose.yml -f compose.vps.yml build api
bash tests/deployment/recovery.sh
```

The rehearsal creates two uniquely named projects and temporary keys. It checks a saved design, screenshot, Markdown and token export, auth and artifact files, fresh login, restored cookie rejection and continued access on the source. It tries a wrong key, truncated ciphertext and an occupied target. Only the disposable projects and test keys are removed. This measures a small fixture. Rehearse a real archive separately to estimate recovery time at production size.
