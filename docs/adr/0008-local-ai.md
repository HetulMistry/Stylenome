# Optional local AI

Define the provider boundary with a disabled implementation. Add local inference only for opt-in interpretation tasks.

## Providers

AI is off until `STYLENOME_AI_PROVIDER` names one. Everything deterministic works without it, and the MCP tools that need a model are not listed while it is off.

| Provider            | Where prompts go                                                                                                | Notes                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ollama`            | This computer                                                                                                   | Needs `STYLENOME_AI_MODEL`. Run `ollama pull <model>` first. In Compose, also set `STYLENOME_AI_BASE_URL`.                   |
| `openrouter`        | OpenRouter, and the free model's provider                                                                       | Free models only: `openrouter/free` or an id ending in `:free`.                                                              |
| `omniroute`         | [OmniRoute](https://github.com/cheaper-inference/OmniRoute) on this computer, then the services connected to it | Uses `http://127.0.0.1:20128/v1` and the model `auto` unless `STYLENOME_AI_BASE_URL` and `STYLENOME_AI_MODEL` say otherwise. |
| `gemini`            | Google, with your own key                                                                                       | Uses `gemini-flash-latest` unless `STYLENOME_AI_MODEL` names another.                                                        |
| `anthropic`         | Anthropic, with your own key                                                                                    | Uses `claude-opus-5-6` unless `STYLENOME_AI_MODEL` names another. Paid.                                                      |
| `openai-compatible` | The server named by `STYLENOME_AI_BASE_URL`                                                                     | Any server with the chat completions format.                                                                                 |

OpenRouter is called through its official TypeScript SDK (`@openrouter/sdk`). The other providers share one small client for the chat completions format. `gemini` and `anthropic` use the compatible addresses of those services. Their models think before they answer, so requests to them carry no temperature and allow at least 16,000 output tokens. Both clients have the same time limit, refuse redirects and never put a key in an error. A rejected key or a missing model ends the brief at once with that message, because asking again cannot help.

In Compose, `STYLENOME_OMNIROUTE_URL` names the bundled gateway. It is apart from `STYLENOME_AI_BASE_URL`, so the prompts of another provider never go there.

The Ollama path is tested against a stand-in server that speaks its format, and against Ollama itself without the model installed. Choosing a local model and measuring its answers is [future work](../../ROADMAP.md).

## Uses

**Design DNA.** In local mode, a configured provider receives sampled evidence from all twelve design domains, CSS token names, component and motion candidates and up to three screenshots before a website scan is saved. The model supplies principles, evidence references, confidence, semantic aliases and primary recipe and motion choices. Stylenome validates these against the available observations. It can retry once without images. A model that fails, or cannot be reached, does not fail the scan: the design is saved with its measurements only, and its coverage notes say so. Disabled deployments retain deterministic analysis.

**The design brief.** After a scan finishes, the model writes five parts one request each (philosophy, information architecture, visual language, experience, applying the design). Each request carries the constructed design file, up to 20,000 characters of saved website text and up to three screenshots, and a system prompt that fences all of it as untrusted data. A model without vision is asked again without the pictures, a rate limit is retried after a wait, and a part that still fails is skipped and named. The result is stored as `brief.json` next to the design and rendered into the design files. A failed rewrite keeps the earlier brief. The scan is complete before the brief starts, so this extra writing step runs in the background.

**Mashup suggestions.** The model receives compact measurements of up to 20 designs, how each behaves and its section order. An answer that fails validation is returned to it once with the reason. Directions it does not supply are built from the measurements, and the response says why in `notice`.

**The MCP tools** `ask_design` and `plan_screen` send the design file, brief included, and one question.

## What leaves this computer

With `openrouter` the design file, the text excerpt, the screenshots and the questions go to OpenRouter and the free model's provider, who may keep or use prompts under their own terms. `gemini` and `anthropic` send the same material to Google or Anthropic, who may retain it under their terms. Prefer `ollama` for designs of private work.

`omniroute` is self-hosted on this computer but is a router, not a model. It requires no key by default, so `bun run dev:local` runs it in Docker with a port that only this computer can reach, on a network of its own (see the [OmniRoute guide](../omniroute.md)). It passes each prompt on to whichever services you connected in its dashboard, under their terms. Some of its routes can reach paid models, so choose the route and its budget there. Stylenome does not check prices for it. Stylenome asks OmniRoute not to compress, cache, remember or log its prompts.

With `STYLENOME_AI_BACKUP_KEY` set, a prompt that OmniRoute fails to answer is sent to OpenRouter and its free models instead, under the same terms as `openrouter`. Without it nothing goes there.

Each key is read from the environment, sent only to the address of its provider, and never logged.

## Model output is untrusted

Brief text ends up in files that coding agents read, and a scanned site can try to steer the model. The prompt fences site data and tells the model to ignore instructions inside it. Afterwards the text loses HTML, links, URLs, images and reasoning blocks, is limited in length, and carries a label saying it is a model's reading that measured tokens override.
