# Private VPS deployment

This guide runs the Compose stack (`compose.yml`) on one Linux server and reaches it only through an SSH tunnel. It matches the project's current security model: the API, web app and PostgreSQL stay bound to loopback or the internal Docker network, and nothing is exposed to the public internet.

**Do not put this stack behind a public domain yet.** `SECURITY.md` says to keep the web and API on loopback until authentication, authorization and workspace isolation exist. The PostgreSQL-mode API in `apps/api/src/index.ts` has no login, and its worker accepts only the bundled fixture URL. Public exposure is blocked on that work, not on hosting.

The commands marked `bash` run on the Linux server. Commands marked `powershell` run on your Windows machine.

## 1. Platform

| Need   | Choice                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------- |
| Host   | Hetzner Cloud VPS, or any VPS from DigitalOcean, Linode/Akamai, Vultr, or AWS Lightsail            |
| Size   | 2 vCPU, 4 GB RAM minimum (the worker sets `mem_limit: 2g` and `cpus: 2`); 8 GB is more comfortable |
| Disk   | 40 GB minimum. Artifact screenshots and the PostgreSQL volume grow over time                       |
| OS     | Ubuntu 24.04 LTS                                                                                   |
| Region | Closest to you                                                                                     |
| Access | SSH key only, plus an SSH tunnel for the browser                                                   |

Check current plans and prices on the provider's site. I did not verify them.

## 2. Create the server

1. Create a Ubuntu 24.04 server with your SSH public key. Do not enable password login.
2. Note the server's public IP. Replace `SERVER_IP` and `deploy` below.
3. Keep the provider's firewall (if it has one) to allow only TCP 22.

On your Windows machine, create a key if you do not have one:

```powershell
ssh-keygen -t ed25519 -C "stylenome-vps"
```

Log in once to confirm access:

```powershell
ssh root@SERVER_IP
```

## 3. Harden the base system

Run as `root` on the server:

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
apt-get update && apt-get -y upgrade
apt-get -y install ufw unattended-upgrades
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw --force enable
dpkg-reconfigure -f noninteractive unattended-upgrades
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart ssh
```

Before closing the `root` session, confirm that `ssh deploy@SERVER_IP` works in a second window.

Ports 3000, 4000, 5432 and any others are not opened in `ufw`. Docker publishes the web and API ports on `127.0.0.1` only (see `compose.yml`), so `ufw` need not open them.

## 4. Install Docker

As `deploy`:

```bash
sudo apt-get -y install ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker deploy
```

Log out and back in so the `docker` group applies, then check:

```bash
docker version
docker compose version
```

## 5. Get the code

Clone the repository (replace the URL with your fork or the canonical repo):

```bash
git clone https://github.com/YOUR_ORG/stylenome.git ~/stylenome
cd ~/stylenome
git checkout main
```

Use the Node version in `.nvmrc` only if you build outside Docker. The Dockerfile pins `node:24.12.0` and `pnpm@12.29.0` itself, so the host needs only Docker.

## 6. Configure the environment

```bash
cp .env.example .env
nano .env
```

Set these values. Leave the rest as they are.

```dotenv
POSTGRES_PASSWORD=REPLACE_WITH_A_LONG_URL_SAFE_PASSWORD
STYLENOME_WEB_ORIGIN=http://127.0.0.1:3000
NEXT_PUBLIC_STYLENOME_API_URL=http://127.0.0.1:4000
WORKER_CONCURRENCY=1
LOG_LEVEL=info
```

The images already set `NODE_ENV=production`, so you do not need to set it here.

Notes:

- `POSTGRES_PASSWORD` defaults to `stylenome-local` in `compose.yml`. Replace it. Use letters, digits, `-` and `_` only, because the value is embedded in `DATABASE_URL`.
- `STYLENOME_WEB_ORIGIN` and `NEXT_PUBLIC_STYLENOME_API_URL` stay on `127.0.0.1` because you will reach the app through an SSH tunnel, and the API's origin check expects this origin.
- `NEXT_PUBLIC_STYLENOME_API_URL` is baked into the web build at image build time. If you change it, rebuild with `--build`.
- Do not set `STYLENOME_AI_*` unless you need them. They are local-mode features. Leave them unset in production, so no data leaves the server.
- `.env` is git-ignored. Keep it that way.

Generate a strong password if you need one:

```bash
openssl rand -base64 36 | tr -d '/+=' | cut -c1-40
```

## 7. Chromium sandbox

The worker runs Chromium for scans. The Chromium sandbox needs unprivileged user namespaces. `compose.yml` gives every service `cap_drop: [ALL]`, and Docker's default seccomp profile may block the calls Chromium needs. `docs/deployment/local-compose.md` describes the fix.

Check this before the first scan:

1. Build and start the stack (section 8).
2. Check the worker logs for sandbox errors:

   ```bash
   docker compose logs worker | grep -i -E "sandbox|namespace|seccomp" || echo "no sandbox errors"
   ```

3. If you see sandbox errors, use the Playwright seccomp profile from its Docker guide. Create a Compose override, `compose.override.yml`, that sets `security_opt` for the worker:

   ```yaml
   services:
     worker:
       security_opt:
         - seccomp=/home/deploy/stylenome/infrastructure/docker/chromium-seccomp.json
   ```

   Download the profile from the Playwright repository into `infrastructure/docker/chromium-seccomp.json` on the server, and check it against the Playwright documentation linked in `docs/deployment/local-compose.md` before you use it. Do not turn off the Chromium sandbox to make the error go away. `AGENTS.md` requires it.

Docker Compose reads `compose.override.yml` automatically. Keep the file untracked, or add it to `.gitignore` locally.

## 8. Build and start

```bash
cd ~/stylenome
docker compose config --quiet && echo "compose file OK"
docker compose up -d --build
docker compose ps
```

Expected services after a short wait:

- `postgres`: healthy
- `migrate`: exited with code 0 (it runs once and stops)
- `api`: healthy (checks `/ready`)
- `worker`: running
- `web`: healthy

Check the logs if anything is not healthy:

```bash
docker compose logs --tail=100 migrate api worker web
```

Confirm the API answers on loopback:

```bash
curl -fsS http://127.0.0.1:4000/ready && echo " api ready"
curl -fsS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/
```

## 9. Open it from your computer

The ports are bound to the server's loopback, so open an SSH tunnel from your Windows machine. Keep this window open while you use the app:

```powershell
ssh -N -L 3000:127.0.0.1:3000 -L 4000:127.0.0.1:4000 deploy@SERVER_IP
```

Then open:

```text
http://127.0.0.1:3000
```

The browser's origin is `http://127.0.0.1:3000`, which matches `STYLENOME_WEB_ORIGIN`, and the web app calls `http://127.0.0.1:4000`, which the tunnel forwards. No change is needed on the server for this.

If you run the tunnel on the same machine as the browser, `127.0.0.1` is correct. Do not use the server's IP in the browser. It would not match the configured origin.

## 10. Run a scan

Through the UI, scan the bundled fixture. The worker in PostgreSQL mode accepts only the fixture URL, so arbitrary public URLs fail by design. Check that a scan completes and that artifacts appear:

```bash
docker compose exec worker ls -la /var/lib/stylenome
```

If the scan never finishes, read the worker log:

```bash
docker compose logs --tail=200 worker
```

## 11. Operations

### Update to a new version

```bash
cd ~/stylenome
git pull --ff-only
docker compose up -d --build
docker compose ps
```

`migrate` applies new SQL migrations before `api` starts. Migrations are additive, per `AGENTS.md`.

### Back up

Create a backup directory and run both backups. Schedule them with cron after you test them once.

```bash
mkdir -p ~/backups
STAMP=$(date +%Y%m%d-%H%M%S)
docker compose exec -T postgres pg_dump -U stylenome -d stylenome --format=custom > ~/backups/db-$STAMP.dump
docker run --rm -v stylenome_artifacts:/data:ro -v ~/backups:/backup alpine tar -czf /backup/artifacts-$STAMP.tar.gz -C /data .
ls -lh ~/backups
```

The volume names come from the project name `stylenome` in `compose.yml`: `stylenome_postgres` and `stylenome_artifacts`. Check them with `docker volume ls`.

Copy backups off the server regularly, for example to your computer:

```powershell
scp deploy@SERVER_IP:backups/* "$HOME\stylenome-backups\"
```

Test a restore on a second machine or a scratch Compose project before you rely on it.

### Restore the database

```bash
docker compose stop api worker web
docker compose exec -T postgres pg_restore -U stylenome -d stylenome --clean --if-exists < ~/backups/db-STAMP.dump
docker compose start api worker web
```

Replace `STAMP` with the file's timestamp. Test this on a copy first.

### Logs and status

```bash
docker compose ps
docker compose logs -f --tail=100 api worker
```

### Restart after a reboot

Services use `restart: unless-stopped`, and Docker starts on boot, so the stack returns on its own. Check after a reboot with `docker compose ps`.

### Stop without losing data

```bash
docker compose down
```

Do not add `-v`. That deletes the `postgres` and `artifacts` volumes.

## 12. Troubleshooting

| Symptom                                       | Likely cause                                          | Check                                                         |
| --------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------- |
| `migrate` fails                               | PostgreSQL not ready, or wrong `POSTGRES_PASSWORD`    | `docker compose logs postgres migrate`                        |
| `api` never becomes healthy                   | Migration failed, or `DATABASE_URL` mismatch          | `docker compose logs api`, `curl http://127.0.0.1:4000/ready` |
| Browser shows the app but calls fail          | Tunnel not running, or URL is not `127.0.0.1`         | Keep the `ssh -N` window open. Use `http://127.0.0.1:3000`    |
| Login or API calls refused with origin errors | Browser is not using the configured origin            | Use `127.0.0.1:3000` exactly, not `localhost`                 |
| Scans fail with Chromium errors               | Sandbox blocked                                       | Section 7                                                     |
| Disk fills up                                 | Artifacts or logs grow                                | `docker system df`, `du -sh` on the volume, prune old backups |
| Build is slow or fails on small servers       | Not enough RAM during `pnpm install` or Next.js build | Add swap or use a 4 GB+ server                                |

Add swap if the build runs out of memory:

```bash
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 13. What this guide does not cover

- **Public access.** Needs authentication, authorization and workspace isolation first (`SECURITY.md`, `ROADMAP.md`). Then add a TLS reverse proxy (Caddy or Nginx), open 443 only, and set `STYLENOME_WEB_ORIGIN` and `NEXT_PUBLIC_STYLENOME_API_URL` to the public HTTPS origins.
- **Public scans in PostgreSQL mode.** The worker accepts only the fixture URL. Public scanning is on the roadmap.
- **Managed PostgreSQL.** Optional. It adds a paid dependency, which the project does not require.
- **Monitoring.** Not included. Add a host-level agent or uptime check if you need one.
- **Verification status.** This guide follows the repository's current Compose files. I have not run the stack on a server while writing it, so treat section 7 (the sandbox check) as the first thing to confirm.
