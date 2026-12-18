import { describe, expect, it } from "vitest";
import { aiFromEnv, chatProvider } from "../../packages/ai/src/index.js";
import type { SiteDna } from "../../packages/dna/src/index.js";
import { checkCss } from "../../packages/mcp/src/check.js";

const dna = {
  color: { colors: [{ hex: "#112233" }], dark: null },
  typography: {
    families: [{ name: "Inter", stack: "Inter, sans-serif" }],
    scale: [{ size: 16 }],
    mobileScale: [],
  },
  shape: { radii: [8], controlRadius: 8, cardRadius: 12, pill: false },
  spacing: { scale: [8, 16], gap: 16, sectionPadding: 64 },
} as unknown as SiteDna;

describe("check_css", () => {
  it("accepts the design's own values", () => {
    expect(
      checkCss(
        dna,
        ":root { --x: #ff0000; }\n.a { color: #123; color: rgb(17 34 51); font-family: 'Inter', sans-serif; font-size: 1rem; border-radius: 12px; padding: 8px 16px; }",
      ).map((f) => f.value),
    ).toEqual([]);
  });

  it("reports values outside the design with their line", () => {
    const findings = checkCss(
      dna,
      "/* #000000 */\n.a {\n  color: #abcdef;\n  font-family: Comic Sans MS;\n  margin: 13px\n}",
    );
    expect(findings.map(({ line, value }) => [line, value])).toEqual([
      [3, "#abcdef"],
      [4, "Comic Sans MS"],
      [5, "13px"],
    ]);
  });
});

describe("AI configuration", () => {
  it("is off unless asked for", () => {
    expect(aiFromEnv({}).id).toBe("disabled");
  });

  it("allows only free OpenRouter models", () => {
    const env = {
      STYLENOME_AI_PROVIDER: "openrouter",
      STYLENOME_AI_API_KEY: "test-key",
    };
    expect(aiFromEnv(env).id).toBe("openrouter:openrouter/free");
    expect(() =>
      aiFromEnv({ ...env, STYLENOME_AI_MODEL: "vendor/paid-model" }),
    ).toThrow(":free");
  });

  it("sends a chat request and keeps server errors short", async () => {
    let sent: RequestInit | undefined;
    let status = 200;
    const provider = chatProvider({
      id: "test",
      baseUrl: "http://127.0.0.1:1/v1/",
      model: "m",
      apiKey: "secret",
      fetch: async (_url, init) => {
        sent = init;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: " Hi " } }] }),
          { status },
        );
      },
    });
    expect(await provider.generate({ prompt: "p" })).toEqual({ text: "Hi" });
    expect(sent?.redirect).toBe("error");
    status = 429;
    await expect(provider.generate({ prompt: "p" })).rejects.toThrow(
      "rate limited",
    );
  });
});
