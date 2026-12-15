import { DomainError } from "@stylenome/errors";
import { disabledAI } from "./provider.js";
import type { AIProvider } from "./provider.js";

export const openRouterUrl = "https://openrouter.ai/api/v1";
export const ollamaUrl = "http://127.0.0.1:11434/v1";
/** OpenRouter picks a free model that is available right now. */
export const freeRouter = "openrouter/free";

interface Completion {
  choices?: { message?: { content?: string | null } }[];
}

/** Any server that speaks the OpenAI chat completions format. */
export function chatProvider({
  id,
  baseUrl,
  model,
  apiKey,
  timeoutMs = 120_000,
  fetch: send = fetch,
}: {
  id: string;
  baseUrl: string;
  model: string;
  apiKey?: string | undefined;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): AIProvider {
  const fail = (message: string, status = 502) =>
    new DomainError("AI_FAILED", message, status);
  return {
    id: `${id}:${model}`,
    capabilities: {
      text: true,
      vision: true,
      embeddings: false,
      structuredOutput: false,
    },
    async generate({ prompt, system, images = [], maxTokens, signal }) {
      const timeout = AbortSignal.timeout(timeoutMs);
      let response: Response;
      let body: Completion;
      try {
        response = await send(
          `${baseUrl.replace(/\/$/, "")}/chat/completions`,
          {
            method: "POST",
            redirect: "error",
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            headers: {
              "content-type": "application/json",
              ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
            },
            body: JSON.stringify({
              model,
              temperature: 0.3,
              max_tokens: maxTokens ?? 3000,
              messages: [
                ...(system ? [{ role: "system", content: system }] : []),
                {
                  role: "user",
                  content: images.length
                    ? [
                        { type: "text", text: prompt },
                        ...images.map(({ mime, data }) => ({
                          type: "image_url",
                          image_url: {
                            url: `data:${mime};base64,${Buffer.from(data).toString("base64")}`,
                          },
                        })),
                      ]
                    : prompt,
                },
              ],
            }),
          },
        );
        if (!response.ok) {
          await response.body?.cancel();
          throw response.status === 429
            ? fail("The AI model is rate limited. Try again later.", 429)
            : fail(`The AI server answered with status ${response.status}.`);
        }
        body = (await response.json()) as Completion;
      } catch (error) {
        if (error instanceof DomainError) throw error;
        throw fail("The AI server could not be reached or took too long.");
      }
      const text = body.choices?.[0]?.message?.content?.trim();
      if (!text) throw fail("The AI model returned no text.");
      return { text };
    },
  };
}

/** AI stays off unless STYLENOME_AI_PROVIDER names one. */
export function aiFromEnv(env: NodeJS.ProcessEnv = process.env): AIProvider {
  const provider = env.STYLENOME_AI_PROVIDER?.trim() || "disabled";
  const model = env.STYLENOME_AI_MODEL?.trim();
  const baseUrl = env.STYLENOME_AI_BASE_URL?.trim();
  const apiKey = env.STYLENOME_AI_API_KEY?.trim();
  if (provider === "disabled") return disabledAI;
  if (provider === "openrouter") {
    const chosen = model || freeRouter;
    if (chosen !== freeRouter && !chosen.endsWith(":free"))
      throw new Error(
        `STYLENOME_AI_MODEL must be ${freeRouter} or end with ":free".`,
      );
    if (!apiKey)
      throw new Error("Set STYLENOME_AI_API_KEY to your OpenRouter key.");
    // The base URL is fixed so that the key only goes to OpenRouter.
    return chatProvider({
      id: provider,
      baseUrl: openRouterUrl,
      model: chosen,
      apiKey,
    });
  }
  if (provider === "ollama" || provider === "openai-compatible") {
    const url = baseUrl || (provider === "ollama" ? ollamaUrl : "");
    if (!url) throw new Error("Set STYLENOME_AI_BASE_URL.");
    if (!model) throw new Error("Set STYLENOME_AI_MODEL.");
    return chatProvider({ id: provider, baseUrl: url, model, apiKey });
  }
  throw new Error(
    "STYLENOME_AI_PROVIDER must be disabled, openrouter, ollama or openai-compatible.",
  );
}
