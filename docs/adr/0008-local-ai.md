# Optional local AI

Define the provider boundary with a disabled implementation. Add local inference only for opt-in interpretation tasks.

## Providers

AI is off until `STYLENOME_AI_PROVIDER` names one. Everything deterministic works without it, and the MCP tools that need a model are not listed while it is off.

| Provider            | Where prompts go                                                                                                | Notes                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ollama`            | This computer                                                                                                   | Needs `STYLENOME_AI_MODEL`. Run `ollama pull <model>` first.                                                                 |
| `openrouter`        | OpenRouter, and the free model's provider                                                                       | Free models only: `openrouter/free` or an id ending in `:free`.                                                              |
| `omniroute`         | [OmniRoute](https://github.com/cheaper-inference/OmniRoute) on this computer, then the services connected to it | Uses `http://127.0.0.1:20128/v1` and the model `auto` unless `STYLENOME_AI_BASE_URL` and `STYLENOME_AI_MODEL` say otherwise. |
| `openai-compatible` | The server named by `STYLENOME_AI_BASE_URL`                                                                     | Any server with the chat completions format.                                                                                 |

OpenRouter is called through its official TypeScript SDK (`@openrouter/sdk`). The other providers share one small client for the chat completions format. Both have the same time limit, refuse redirects and never put a key in an error.

## Uses

**Design DNA.** In local mode, a configured provider receives sampled evidence from all twelve design domains, CSS token names, component and motion candidates and up to three screenshots before a website scan is saved. The model supplies principles, evidence references, confidence, semantic aliases and primary recipe and motion choices. Stylenome validates these against the available observations. It can retry once without images. A model that fails, or cannot be reached, does not fail the scan: the design is saved with its measurements only, and its coverage notes say so. Disabled deployments retain deterministic analysis.

**The design brief.** After a scan finishes, the model writes five parts one request each (philosophy, information architecture, visual language, experience, applying the design). Each request carries the constructed design file, up to 20,000 characters of saved website text and up to three screenshots, and a system prompt that fences all of it as untrusted data. A model without vision is asked again without the pictures, a rate limit is retried after a wait, and a part that still fails is skipped and named. The result is stored as `brief.json` next to the design and rendered into the design files. A failed rewrite keeps the earlier brief. The scan is complete before the brief starts, so this extra writing step runs in the background.

**The MCP tools** `ask_design` and `plan_screen` send the design file, brief included, and one question.

## What leaves this computer

With `openrouter` the design file, the text excerpt, the screenshots and the questions go to OpenRouter and the free model's provider, who may keep or use prompts under their own terms. Prefer `ollama` for designs of private work.

`omniroute` is self-hosted on this computer but is a router, not a model. It listens on every network interface and requires no key by default, so start it with `OMNIROUTE_SERVER_HOST=127.0.0.1`, as the [OmniRoute guide](../omniroute.md) shows. It passes each prompt on to whichever services you connected in its dashboard, under their terms. Some of its routes can reach paid models, so choose the route and its budget there. Stylenome does not check prices for it. Stylenome asks OmniRoute not to compress, cache, remember or log its prompts.

The key is read from the environment, sent only to the address of the chosen provider, and never logged.

## Model output is untrusted

Brief text ends up in files that coding agents read, and a scanned site can try to steer the model. The prompt fences site data and tells the model to ignore instructions inside it. Afterwards the text loses HTML, links, URLs, images and reasoning blocks, is limited in length, and carries a label saying it is a model's reading that measured tokens override.
