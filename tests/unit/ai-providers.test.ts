import { afterEach, describe, expect, it, vi } from "vitest";
import { aiFromEnv, openRouterProvider } from "../../packages/ai/src/index.js";

afterEach(() => vi.unstubAllGlobals());

const reply = (content: unknown) => ({
  id: "1",
  object: "chat.completion",
  created: 1,
  model: "vendor/model:free",
  system_fingerprint: null,
  choices: [
    {
      index: 0,
      finish_reason: "stop",
      message: { role: "assistant", content },
    },
  ],
});

function openRouter(answer: () => Response) {
  const requests: Request[] = [];
  const provider = openRouterProvider({
    model: "openrouter/free",
    apiKey: "secret-key",
    fetch: async (input, init) => {
      requests.push(new Request(input, init));
      return answer();
    },
  });
  return { provider, requests };
}

describe("OpenRouter SDK provider", () => {
  it("sends one chat request with pictures to OpenRouter only", async () => {
    const { provider, requests } = openRouter(() =>
      Response.json(reply(" Hi ")),
    );
    expect(
      await provider.generate({
        prompt: "look",
        system: "rules",
        images: [{ mime: "image/jpeg", data: new Uint8Array([255, 216]) }],
        maxTokens: 50,
      }),
    ).toEqual({ text: "Hi" });
    expect(provider.id).toBe("openrouter:openrouter/free");
    const [request] = requests;
    expect(request!.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(request!.redirect).toBe("error");
    expect(request!.headers.get("authorization")).toBe("Bearer secret-key");
    expect(request!.headers.get("http-referer")).toBeNull();
    expect(await request!.json()).toMatchObject({
      model: "openrouter/free",
      max_tokens: 50,
      messages: [
        { role: "system", content: "rules" },
        {
          role: "user",
          content: [
            { type: "text", text: "look" },
            {
              type: "image_url",
              image_url: { url: "data:image/jpeg;base64,/9g=" },
            },
          ],
        },
      ],
    });
  });

  it("keeps the text of an answer the SDK does not recognize", async () => {
    const { provider } = openRouter(() =>
      Response.json({
        choices: [{ message: { content: [{ type: "text", text: "Kept" }] } }],
      }),
    );
    expect(await provider.generate({ prompt: "p" })).toEqual({ text: "Kept" });
  });

  it.each([
    [429, "rate limited"],
    [401, "rejected the key"],
    [503, "status 503"],
  ])("reports status %i once, without the key", async (status, message) => {
    const { provider, requests } = openRouter(() =>
      Response.json(
        { error: { code: status, message: "secret-key leaked" } },
        { status },
      ),
    );
    const error = await provider.generate({ prompt: "p" }).catch((e) => e);
    expect(String(error)).toContain(message);
    expect(String(error)).not.toContain("secret-key");
    expect(error.status).toBe(status === 429 ? 429 : 502);
    expect(requests).toHaveLength(1);
  });

  it("stops when the caller does", async () => {
    const provider = openRouterProvider({
      model: "openrouter/free",
      apiKey: "k",
      fetch: (input) =>
        new Promise((_, reject) => {
          const { signal } = input as Request;
          if (signal.aborted) reject(signal.reason);
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    });
    const controller = new AbortController();
    const pending = provider.generate({
      prompt: "p",
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toThrow("could not be reached");
  });
});

it("keeps Ollama prompts on this computer, also beside OmniRoute", async () => {
  const send = vi.fn(async () => Response.json(reply("ok")));
  vi.stubGlobal("fetch", send);
  const env = {
    STYLENOME_AI_MODEL: "any",
    STYLENOME_OMNIROUTE_URL: "http://omniroute:20128/v1",
  };
  const provider = aiFromEnv({ ...env, STYLENOME_AI_PROVIDER: "ollama" });
  expect(await provider.generate({ prompt: "p" })).toEqual({ text: "ok" });
  await aiFromEnv({
    ...env,
    STYLENOME_AI_PROVIDER: "omniroute",
  }).generate({ prompt: "p" });
  expect(send.mock.calls.map(([url]: unknown[]) => url)).toEqual([
    "http://127.0.0.1:11434/v1/chat/completions",
    "http://omniroute:20128/v1/chat/completions",
  ]);
  expect(() => aiFromEnv({ STYLENOME_AI_PROVIDER: "ollama" })).toThrow(
    "STYLENOME_AI_MODEL",
  );
});

describe("OmniRoute provider", () => {
  it("defaults to the local gateway and keeps prompts out of its logs", async () => {
    const send = vi.fn(async () => Response.json(reply("ok")));
    vi.stubGlobal("fetch", send);
    const provider = aiFromEnv({ STYLENOME_AI_PROVIDER: "omniroute" });
    expect(provider.id).toBe("omniroute:auto");
    await provider.generate({ prompt: "p" });
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:20128/v1/chat/completions");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-omniroute-no-log")).toBe("true");
    expect(headers.get("x-omniroute-compression")).toBe("off");
  });

  it("takes another address, model and key", async () => {
    const send = vi.fn(async () => Response.json(reply("ok")));
    vi.stubGlobal("fetch", send);
    await aiFromEnv({
      STYLENOME_AI_PROVIDER: "omniroute",
      STYLENOME_AI_BASE_URL: "http://127.0.0.1:9000/v1/",
      STYLENOME_AI_MODEL: "auto/vision",
      STYLENOME_AI_API_KEY: "key",
    }).generate({ prompt: "p" });
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:9000/v1/chat/completions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer key");
    expect(String(init.body)).toContain('"auto/vision"');
    // A routed model may think first, which counts against the limit.
    expect(JSON.parse(String(init.body)).max_tokens).toBe(16_000);
  });

  it("asks OpenRouter only when the gateway fails, and names both failures", async () => {
    const env = {
      STYLENOME_AI_PROVIDER: "omniroute",
      STYLENOME_AI_BACKUP_KEY: "backup-key",
    };
    const asked: string[] = [];
    const answers = { "127.0.0.1": 200, "openrouter.ai": 200 };
    vi.stubGlobal(
      "fetch",
      async (input: string | Request, init?: RequestInit) => {
        const request = new Request(input, init);
        const { hostname } = new URL(request.url);
        const key = request.headers.get("authorization");
        asked.push(`${hostname} ${key}`);
        const status = answers[hostname as keyof typeof answers];
        return Response.json(status === 200 ? reply(hostname) : {}, { status });
      },
    );
    const ask = () => aiFromEnv(env).generate({ prompt: "p" });
    expect(await ask()).toEqual({ text: "127.0.0.1" });
    expect(asked).toEqual(["127.0.0.1 null"]);
    answers["127.0.0.1"] = 404;
    expect(await ask()).toEqual({ text: "openrouter.ai" });
    expect(asked.at(-1)).toBe("openrouter.ai Bearer backup-key");
    answers["openrouter.ai"] = 429;
    await expect(ask()).rejects.toMatchObject({
      status: 429,
      message: expect.stringMatching(/no service.*backup failed too.*rate/s),
    });
  });
});

it("asks hosted models without a temperature and explains a missing one", async () => {
  const bodies: Record<string, unknown>[] = [];
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    urls.push(url);
    bodies.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 404 });
  });
  for (const provider of ["gemini", "anthropic"]) {
    const env = { STYLENOME_AI_PROVIDER: provider };
    expect(() => aiFromEnv(env)).toThrow("STYLENOME_AI_API_KEY");
    await expect(
      aiFromEnv({ ...env, STYLENOME_AI_API_KEY: "test" }).generate({
        prompt: "hi",
        maxTokens: 600,
      }),
    ).rejects.toThrow("no service is connected");
  }
  expect(urls.map((url) => new URL(url).host)).toEqual([
    "generativelanguage.googleapis.com",
    "api.anthropic.com",
  ]);
  for (const body of bodies) {
    expect(body).not.toHaveProperty("temperature");
    expect(body.max_tokens).toBe(16_000);
  }
});
