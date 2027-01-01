# Caddy on a shared VPS

One Caddy owns ports 80 and 443 of the server, gets the HTTPS certificates, and sends each domain to its project. It uses the official `caddy:2-alpine` image. The README lists [the other containers](../../README.md#containers-and-images). Each project keeps its own Compose file, databases and private networks. Only a project's own gateway joins the shared network `edge`.

```text
internet -> Caddy (80, 443) -> edge network -> Stylenome's Nginx (8082) -> web and API
                                            -> another project
```

You need Caddy only for a public domain. A private server can stay on the [SSH tunnel](pipeline.md#start-locally).

## Start Caddy once

Caddy is a Compose project of its own, so deploying Stylenome never restarts it. Keep its files outside the release folders:

```bash
mkdir -p ~/caddy
cp -r compose.caddy.yml infrastructure ~/caddy/
cp apps/web/app/50x.html ~/caddy/infrastructure/caddy/
cd ~/caddy
docker compose -f compose.caddy.yml up -d
```

Open ports 80 and 443 in the firewall. Port 443 also uses UDP.

## Add Stylenome

1. **Create the operator account first**, through the [SSH tunnel](pipeline.md#start-locally). The first signup owns the server. Nginx refuses signups that come through Caddy, so nobody on the internet can claim it, unless you [let anyone sign up](#let-anyone-sign-up). With [email](../email.md) on, open the sign-up link on the computer that runs the tunnel.
2. Point the domain's DNS at the server.
3. Add `STYLENOME_DOMAIN=stylenome.example.com` to `~/stylenome/.env` and deploy. The release script then adds [compose.domain.yml](../../compose.domain.yml), which sets the public address and joins Nginx to `edge`.
4. Tell Caddy about it:

```bash
cd ~/caddy/infrastructure/caddy/sites
cp stylenome.caddy.example stylenome.caddy
nano stylenome.caddy
docker compose -f ~/caddy/compose.caddy.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
```

With a domain, log in at the domain. The API then accepts only that address as its origin, so signing in through the tunnel no longer works. To go back, remove `STYLENOME_DOMAIN` and deploy again. Browsers that opened the domain keep refusing plain HTTP for it and its subdomains for a year.

## Update an older setup

A deployment does not change Caddy's files. If your `stylenome.caddy` has no `handle_errors`, Caddy answers with an empty `502` whenever Nginx is away. From a clone of the current version, copy the error page, take over the two blocks of [the example](../../infrastructure/caddy/sites/stylenome.caddy.example) and reload:

```bash
cp apps/web/app/50x.html ~/caddy/infrastructure/caddy/
nano ~/caddy/infrastructure/caddy/sites/stylenome.caddy
docker compose -f ~/caddy/compose.caddy.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
```

## Let anyone sign up

A server is private to its first account. To run it as a public site instead:

1. Turn on [email](../email.md), so that every address is confirmed. The API does not start without it.
2. Add `STYLENOME_OPEN_SIGNUP=1` to `~/stylenome/.env` and deploy. With [GitHub Actions delivery](pipeline.md#enable-github-actions-delivery), set it as a repository variable.
3. Read the [privacy policy](../../apps/web/src/pages/privacy.astro) and [terms](../../apps/web/src/pages/terms.astro) of your site. They switch to a text for public sites, and you answer for them. The policy names `contact@` at your domain, so set that address up. These texts describe stylenome.site: Google Gemini as the AI provider, daily backups, accounts from age 18 and the laws of India. Change them where your site differs.

Every account sees only its own scans. These [limits](../../apps/api/src/limits.ts) keep one account from using up the server. They count for your own account too:

| For            | Limit                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Website scans  | 30 pages, one at a time, 10 a day                                                              |
| Page scans     | 30 a day                                                                                       |
| AI requests    | 20 a day for new briefs and mashup ideas. Share links get no AI tools                          |
| Saved designs  | 25, of which 3 can repeat                                                                      |
| Emails         | 10 an hour for each kind from one client                                                       |
| The whole site | 2,000 accounts and 2,000 designs, 20 scans in line, no new scans below 2 GB of free disk space |

Every scan can use your AI key, so set a spending limit at its provider. Check that [backups](backups.md) run before other people store their work here. To close sign-up again, remove the setting and deploy. The accounts stay, and so do the limits. A release from before this setting does not start once a second account exists, so you cannot roll back to one.

## Let another site embed the public pages

By default no other site can show Stylenome in a frame. To allow one, add its origin to `~/stylenome/.env` and deploy. Separate several with spaces:

```bash
STYLENOME_FRAME_ORIGINS=https://portfolio.example.com
```

This covers the landing page, About and the guides on the public domain. Login, sign-up, shared designs and the dashboard still refuse to load in a frame, so a click there cannot be hijacked.

## Security headers

Nginx sends every page with a content security policy, HSTS, `nosniff`, no referrer, and the opener, resource and permissions policies. The web app allows its own scripts by hash in [astro.config.ts](../../apps/web/astro.config.ts), so an injected script does not run. Inline styles stay allowed, because designs are shown in their own colors.

- **Google and GitHub login** loads Clerk's script from `clerk.` in front of your domain, its default address. With another address, change `clerk` in that file.
- **Cloudflare Web Analytics**, if you turn it on, runs only on the public pages of a server with open sign-up. Other pages refuse its script, because it reports their address, which can hold a share token.
- **A new inline script** needs its hash in `inlineScripts` there, or the browser refuses it.
- **`Cross-Origin-Embedder-Policy: credentialless`** loads files from other sites without cookies, unless they are requested with CORS.
- **Sent, but without effect:** `Integrity-Policy` has an empty list, because Clerk's script has no fixed hash and a real list would block login. `Clear-Site-Data` clears only client hints, which Stylenome does not use; any stronger value would log people out or wipe their settings. `X-XSS-Protection: 0` turns off an obsolete filter.

## Add another project

Join the project's own web container to `edge` with an alias:

```yaml
services:
  web:
    networks:
      default:
      edge:
        aliases: [shop]
networks:
  edge:
    external: true
```

Then add `sites/shop.caddy` and reload Caddy:

```text
shop.example.com {
	reverse_proxy shop:3000
}
```

Keep databases off `edge`. Every container on it can reach the others, and Stylenome's Nginx believes the client address that arrives on port 8082, which it uses for request limits.
