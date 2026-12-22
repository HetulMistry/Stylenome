# OmniRoute

[OmniRoute](https://github.com/cheaper-inference/OmniRoute) is an optional, self-hosted router that passes Stylenome's AI prompts on to the services you connect. It needs no OmniRoute cloud account. These steps were checked with OmniRoute 3.8.55. What it receives is in [optional local AI](adr/0008-local-ai.md).

## Install and start

```sh
npm install -g omniroute
```

Start it on this computer only. On macOS and Linux:

```sh
OMNIROUTE_SERVER_HOST=127.0.0.1 omniroute serve --no-open
```

In Windows PowerShell:

```powershell
$env:OMNIROUTE_SERVER_HOST = '127.0.0.1'; omniroute serve --no-open
```

Without `OMNIROUTE_SERVER_HOST`, OmniRoute accepts connections from the whole network, and by default it asks for no API key. Keep the terminal open while you use it, and press Ctrl+C to stop it.

## Open the dashboard

With OmniRoute running, open <http://127.0.0.1:20128/dashboard>, or run `omniroute dashboard`.

The first password is `CHANGEME`, unless `INITIAL_PASSWORD` was set before the first sign-in. It is publicly known, so change it under **Settings > Security** (<http://127.0.0.1:20128/dashboard/settings/security>). This password only opens the dashboard. It is not an API key and does not belong in Stylenome's `.env`.

## Reset the password

Use this when you have forgotten the password. The old one is not needed.

1. Stop OmniRoute with Ctrl+C in its terminal.
2. Run the reset and enter a new password of at least 8 characters twice. It is visible while you type.

   ```sh
   omniroute reset-password
   ```

3. Start OmniRoute again with the command above and sign in.

Only the password changes. Connected services and keys are kept. Changing `INITIAL_PASSWORD` later has no effect, because the saved password is used from then on.

If the reset reports "Database not found", start OmniRoute once first. If you set `DATA_DIR` for the server, set it for the reset too. The database is `storage.sqlite` in one of these folders:

| System          | Default folder                                                 |
| --------------- | -------------------------------------------------------------- |
| Windows         | `%APPDATA%\omniroute`                                          |
| macOS and Linux | `~/.omniroute`, or `$XDG_CONFIG_HOME/omniroute` when it is set |

An older `~/.omniroute` folder can take precedence on any system. Do not delete the folder to reset a password: it also holds your connected services and the key that encrypts them.

## Connect Stylenome

Connect at least one service in the dashboard, and set its route and budget there, because some routes can reach paid models. Then set this in Stylenome's `.env` and restart the API:

```sh
STYLENOME_AI_PROVIDER=omniroute
STYLENOME_AI_API_KEY=
STYLENOME_AI_MODEL=auto
```

The key can stay empty unless OmniRoute runs with `REQUIRE_API_KEY=true`. In that case, create one in the dashboard under **API Keys**.

## Troubleshooting

| Message in Stylenome                                | Cause                                                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| The AI server could not be reached or took too long | OmniRoute is not running, or the model was too slow.                                   |
| The AI server answered with status 404              | No connected service can serve the model. Connect one, or change `STYLENOME_AI_MODEL`. |
| The AI server rejected the key                      | OmniRoute requires a key. Create one and set `STYLENOME_AI_API_KEY`.                   |
| The AI model returned no text                       | The chosen model sent an empty answer. Choose a different model or route in OmniRoute. |
