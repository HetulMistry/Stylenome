# OmniRoute

[OmniRoute](https://github.com/cheaper-inference/OmniRoute) is an optional, self-hosted router that passes Stylenome's AI prompts on to the services you connect. It needs no OmniRoute cloud account. What it receives is in [optional local AI](adr/0008-local-ai.md).

It is a tool for the person who runs Stylenome, not for its users. It runs in Docker, and only the computer that runs it can open the dashboard. On a VPS it is [optional](#on-a-vps).

## Start

Install Docker, then set this in Stylenome's `.env`:

```sh
STYLENOME_AI_PROVIDER=omniroute
STYLENOME_AI_API_KEY=
STYLENOME_AI_MODEL=auto
```

`bun run dev:local` now starts OmniRoute with the web app and API. So does `bun run stack:up`, which runs [everything in Docker](../README.md#everything-in-docker-on-this-computer). The first start downloads the image, about 530 MB. Ctrl+C stops all of them. If something already answers on port 20128, that one is used. OmniRoute is not started when `STYLENOME_AI_BASE_URL` is set. Without Docker, Stylenome runs without AI.

The version is pinned in [compose.yml](../compose.yml) and was checked with 3.8.56. Its data is in the Docker volume `stylenome-dev_omniroute`, which holds your connected services and the key that encrypts them.

## Move from the npm version

Do this once, before the container starts for the first time. Stop the npm version first: two copies that use the same logins can sign each other out. The command does nothing when the volume already has data.

In Windows PowerShell:

```powershell
docker compose -f compose.dev.yml run --rm --no-deps -v "${env:APPDATA}/omniroute:/from:ro" --entrypoint sh omniroute -c "test ! -e /app/data/storage.sqlite && cp -r /from/. /app/data/"
```

On macOS and Linux, use `-v "$HOME/.omniroute:/from:ro"` instead. The old folder stays as it is. When the dashboard shows your services, run `npm uninstall -g omniroute`.

## Open the dashboard

With OmniRoute running, set a password of at least 8 characters. It is visible while you type.

```sh
bun run omniroute:password
```

Then sign in at <http://127.0.0.1:20128/login>. Do this instead of the setup wizard: in Docker the wizard moves on without saving a password, and then cannot connect a service. If `INITIAL_PASSWORD` was set before the first start, sign in with that instead.

This password only opens the dashboard. It is not an API key and does not belong in Stylenome's `.env`.

## Reset the password

Use this when you have forgotten the password.

```sh
bun run omniroute:password
```

Only the password changes. Connected services and keys are kept. Do not delete the volume to reset a password. Changing `INITIAL_PASSWORD` later has no effect, because the saved password is used from then on.

## Connect a service

Connect at least one service in the dashboard, and set its route and budget there, because some routes can reach paid models. `STYLENOME_AI_API_KEY` can stay empty unless `.env` sets `REQUIRE_API_KEY=true`. In that case, create a key in the dashboard under **API Keys**.

## On a VPS

Add `STYLENOME_AI_PROVIDER=omniroute`, `STYLENOME_AI_MODEL=auto`, `COMPOSE_PROFILES=omniroute`, `REQUIRE_API_KEY=true` and a private `INITIAL_PASSWORD` to the server's `.env`, then deploy. Create a key in the dashboard, set it as `STYLENOME_AI_API_KEY` and deploy again. The dashboard is published on the server's loopback only. Reach it through SSH with `ssh -N -L 20128:127.0.0.1:20128 user@your-vps`, and never give it a public domain.

## Troubleshooting

| Message in Stylenome                                              | Cause                                                                                                                                           |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| The AI server could not be reached or took too long               | OmniRoute is not running, or the model was too slow.                                                                                            |
| The AI server has no such model, or no service is connected to it | No connected service can serve the model. Connect one, or change `STYLENOME_AI_MODEL`.                                                          |
| The AI server rejected the key                                    | OmniRoute requires a key. Create one and set `STYLENOME_AI_API_KEY`. After "The OpenRouter backup failed too", check `STYLENOME_AI_BACKUP_KEY`. |
| The AI model returned no text                                     | The chosen model sent an empty answer. Choose a different model or route in OmniRoute.                                                          |
