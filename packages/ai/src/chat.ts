import { DomainError } from "@stylenome/errors";
import { OpenRouterCore } from "@openrouter/sdk/core.js";
import { chatSend } from "@openrouter/sdk/funcs/chatSend.js";
import { HTTPClient } from "@openrouter/sdk/lib/http.js";
import {
  OpenRouterError,
  ResponseValidationError,
} from "@openrouter/sdk/models/errors";
import { disabledAI } from "./provider.js";
import type { AIProvider } from "./provider.js";

export const openRouterUrl = "https://openrouter.ai/api/v1";
export const ollamaUrl = "http://127.0.0.1:11434/v1";
/** A gateway the user runs, which routes to the providers they connected. */
export const omniRouteUrl = "http://127.0.0.1:20128/v1";
/**
 * Evidence keys must come back unchanged and a second try needs a new answer.
 * Website text does not belong in the gateway's memory or call logs.
 */
const omniRouteHeaders = {
  "x-omniroute-compression": "off",
  "x-omniroute-no-cache": "true",
  "x-omniroute-no-memory": "true",
  "x-omniroute-no-log": "true",
};
/** Hosted services the user has a key for. Both speak the same chat format. */
const hosted = {
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-flash-latest",
  },
  anthropic: {
    baseUrl: "https://api.anthropic.com/v1",
    model: "claude-opus-5-6",
  },
};
/** Thinking counts as output, so a short limit would cut the answer off. */
const thinkingTokens = 16_000;
/** OpenRouter picks a free model that is available right now. */
export const freeRouter = "openrouter/free";

const timeout = 120_000;
type Input = Parameters<AIProvider["generate"]>[0];

const fail = (message: string, status = 502) =>
  new DomainError("AI_FAILED", message, status);
/** Asking again cannot help until the settings change. */
const misconfigured = (message: string) =>
  new DomainError("AI_MISCONFIGURED", message, 502);
const failStatus = (status: number) =>
  status === 429
    ? fail("The AI model is rate limited. Try again later.", 429)
    : status === 401 || status === 403
      ? misconfigured(
          "The AI server rejected the key. Check the AI keys in .env.",
        )
      : status === 404
        ? misconfigured(
            "The AI server has no such model, or no service is connected to it. Check STYLENOME_AI_MODEL and the connections of your AI router.",
          )
        : fail(`The AI server answered with status ${status}.`);

/** Shares deadlines and short, key-free errors between the chat clients. */
function textProvider(
  id: string,
  timeoutMs: number,
  ask: (input: Input, signal: AbortSignal) => Promise<unknown>,
): AIProvider {
  return {
    id,
    capabilities: {
      text: true,
      vision: true,
      embeddings: false,
      structuredOutput: false,
    },
    async generate(input) {
      const deadline = AbortSignal.timeout(timeoutMs);
      let body: unknown;
      try {
        body = await ask(
          input,
          input.signal ? AbortSignal.any([input.signal, deadline]) : deadline,
        );
      } catch (error) {
        if (error instanceof DomainError) throw error;
        throw fail("The AI server could not be reached or took too long.");
      }
      const text = answer(body);
      if (!text) throw fail("The AI model returned no text.");
      return { text };
    },
  };
}

/** Reads the first answer. Some servers send its text in parts. */
function answer(body: unknown) {
  const content = (
    body as { choices?: { message?: { content?: unknown } }[] } | null
  )?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part: { text?: unknown }) =>
      typeof part?.text === "string" ? part.text : "",
    )
    .join("")
    .trim();
}

/** Many models wrap their JSON in prose or a code fence. */
export function readJson(text: string): unknown {
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error("The answer has no JSON.");
  const close = text[start] === "[" ? "]" : "}";
  return JSON.parse(text.slice(start, text.lastIndexOf(close) + 1));
}

const dataUrl = ({ mime, data }: NonNullable<Input["images"]>[number]) =>
  `data:${mime};base64,${Buffer.from(data).toString("base64")}`;

export function chatProvider({
  id,
  baseUrl,
  model,
  apiKey,
  headers,
  thinks = false,
  timeoutMs = timeout,
  fetch: send = fetch,
}: {
  id: string;
  baseUrl: string;
  model: string;
  apiKey?: string | undefined;
  headers?: Record<string, string>;
  /** The model always thinks first and rejects a temperature. */
  thinks?: boolean;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): AIProvider {
  return textProvider(
    `${id}:${model}`,
    timeoutMs,
    async ({ prompt, system, images = [], maxTokens = 3000 }, signal) => {
      const response = await send(
        `${baseUrl.replace(/\/$/, "")}/chat/completions`,
        {
          method: "POST",
          redirect: "error",
          signal,
          headers: {
            ...headers,
            "content-type": "application/json",
            ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            stream: false,
            ...(thinks ? {} : { temperature: 0.3 }),
            max_tokens: thinks
              ? Math.max(maxTokens, thinkingTokens)
              : maxTokens,
            messages: [
              ...(system ? [{ role: "system", content: system }] : []),
              {
                role: "user",
                content: images.length
                  ? [
                      { type: "text", text: prompt },
                      ...images.map((image) => ({
                        type: "image_url",
                        image_url: { url: dataUrl(image) },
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
        throw failStatus(response.status);
      }
      return response.json();
    },
  );
}

/** OpenRouter through its official SDK. The key only goes to OpenRouter. */
export function openRouterProvider({
  model,
  apiKey,
  timeoutMs = timeout,
  fetch: send = fetch,
}: {
  model: string;
  apiKey: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): AIProvider {
  const client = new OpenRouterCore({
    apiKey,
    serverURL: openRouterUrl,
    httpClient: new HTTPClient({ fetcher: send }),
    // Without a logger, OPENROUTER_DEBUG would print the key to the console.
    debugLogger: { group() {}, groupEnd() {}, log() {} },
  });
  return textProvider(
    `openrouter:${model}`,
    timeoutMs,
    async ({ prompt, system, images = [], maxTokens = 3000 }, signal) => {
      const result = await chatSend(
        client,
        {
          chatRequest: {
            model,
            stream: false,
            temperature: 0.3,
            maxTokens,
            messages: [
              ...(system ? [{ role: "system" as const, content: system }] : []),
              {
                role: "user",
                content: images.length
                  ? [
                      { type: "text", text: prompt },
                      ...images.map((image) => ({
                        type: "image_url" as const,
                        imageUrl: { url: dataUrl(image) },
                      })),
                    ]
                  : prompt,
              },
            ],
          },
        },
        // The callers retry, with a limit. The SDK would go on for an hour.
        { signal, redirect: "error", retries: { strategy: "none" } },
      );
      if (result.ok) return result.value;
      // A free model may add or omit a field the SDK checks. Keep its text.
      if (
        result.error instanceof ResponseValidationError &&
        result.error.statusCode < 400
      )
        return result.error.rawValue;
      throw result.error instanceof OpenRouterError
        ? failStatus(result.error.statusCode)
        : result.error;
    },
  );
}

/**
 * Asks the second provider when the first fails for any reason.
 * shortcut: a caller's own deadline can end during a slow first try, give the
 * first a shorter limit if that happens in practice.
 */
export const withBackup = (
  first: AIProvider,
  second: AIProvider,
): AIProvider => ({
  id: `${first.id} or ${second.id}`,
  capabilities: first.capabilities,
  async generate(input) {
    try {
      return await first.generate(input);
    } catch (error) {
      if (input.signal?.aborted) throw error;
      try {
        return await second.generate(input);
      } catch (other) {
        throw fail(
          `${(error as Error).message} The OpenRouter backup failed too: ${(other as Error).message}`,
          other instanceof DomainError ? other.status : 502,
        );
      }
    }
  },
});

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
    return openRouterProvider({ model: chosen, apiKey });
  }
  if (provider === "omniroute") {
    const omniRoute = chatProvider({
      id: provider,
      // Compose names its own gateway apart from STYLENOME_AI_BASE_URL, or the
      // prompts of another provider would go there too.
      baseUrl: baseUrl || env.STYLENOME_OMNIROUTE_URL?.trim() || omniRouteUrl,
      model: model || "auto",
      apiKey,
      headers: omniRouteHeaders,
      // It may route to a model that thinks first.
      thinks: true,
    });
    const backupKey = env.STYLENOME_AI_BACKUP_KEY?.trim();
    return backupKey
      ? withBackup(
          omniRoute,
          openRouterProvider({ model: freeRouter, apiKey: backupKey }),
        )
      : omniRoute;
  }
  if (provider === "gemini" || provider === "anthropic") {
    if (!apiKey)
      throw new Error(`Set STYLENOME_AI_API_KEY to your ${provider} key.`);
    const { baseUrl, model: usual } = hosted[provider];
    return chatProvider({
      id: provider,
      baseUrl,
      model: model || usual,
      apiKey,
      thinks: true,
    });
  }
  if (provider === "ollama" || provider === "openai-compatible") {
    const url = baseUrl || (provider === "ollama" ? ollamaUrl : "");
    if (!url) throw new Error("Set STYLENOME_AI_BASE_URL.");
    if (!model) throw new Error("Set STYLENOME_AI_MODEL.");
    return chatProvider({ id: provider, baseUrl: url, model, apiKey });
  }
  throw new Error(
    "STYLENOME_AI_PROVIDER must be disabled, openrouter, omniroute, gemini, anthropic, ollama or openai-compatible.",
  );
}
