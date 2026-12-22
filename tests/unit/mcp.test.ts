import { describe, expect, it } from "vitest";
import { aiFromEnv, chatProvider } from "../../packages/ai/src/index.js";
import { renderDna, tailwindTokens } from "../../packages/dna/src/index.js";
import { checkCss } from "../../packages/mcp/src/check.js";
import { siteFixture } from "../site-fixture.js";

const dna = siteFixture();
dna.color.colors = [
  { hex: "#112233", role: "text", uses: 1 },
  { hex: "#445566", role: "accent", uses: 1 },
];
dna.color.gradients = ["linear-gradient(#aa0000, rgba(0, 170, 0, 0.5))"];
dna.typography.families = [
  { role: "body", name: "Inter", stack: "Inter, sans-serif" },
];
dna.typography.scale = [
  {
    role: "body",
    size: 16,
    lineHeight: 1.5,
    weight: 400,
    letterSpacing: "normal",
    transform: "none",
  },
];
Object.assign(dna.shape, {
  radii: [8],
  controlRadius: 8,
  cardRadius: 12,
  shadows: ["rgba(1, 2, 3, 0.2) 0px 4px 9px 0px"],
});
Object.assign(dna.spacing, { scale: [8, 16], gap: 16, sectionPadding: 64 });
dna.components.components = [
  {
    kind: "button",
    count: 3,
    variants: [
      {
        count: 3,
        style: { background: "var(--color-accent)", padding: "7px 15px" },
        states: [
          {
            state: "hover",
            selector: ".btn:hover",
            declarations: "background-color: #0a0b0c; border-radius: 5px",
          },
        ],
      },
    ],
  },
];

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

describe("check_css on what agents write", () => {
  const values = (css: string) => checkCss(dna, css).map((f) => f.value);

  it("accepts everything that the design file shows", () => {
    const shown = [...renderDna(dna).matchAll(/```css\n([\s\S]*?)```/g)]
      .map((match) => match[1])
      .join("\n");
    expect(shown).toContain(".button:hover");
    expect(checkCss(dna, shown)).toEqual([]);
    expect(checkCss(dna, tailwindTokens(dna))).toEqual([]);
    expect(
      values(
        `.a { background: ${dna.color.gradients[0]}; box-shadow: ${dna.shape.shadows[0]} }`,
      ),
    ).toEqual([]);
  });

  it("reads every way to write a color", () => {
    expect(
      values(
        ".a { color: hsl(210 50% 13%); fill: oklch(0.2475 0.0388 253); border: 1px solid red; background: url(#abcdef) }\n.b { color: hsl(0 100% 50%); grid-area: red }",
      ),
    ).toEqual(["red", "hsl(0 100% 50%)"]);
  });

  it("reads the font shorthand and names the closest token", () => {
    const [size, font] = checkCss(
      dna,
      '.a { font: 600 18px/1.4 "Papyrus", serif }',
    ).sort((a, b) => a.value.localeCompare(b.value));
    expect(size).toMatchObject({ value: "18px" });
    expect(size!.problem).toContain("var(--text-body), 16px");
    expect(font).toMatchObject({ value: "Papyrus" });
  });

  it("reports design tokens that do not exist", () => {
    expect(
      values(
        ":root { --color-own: #fff } .a { color: var(--color-primary); fill: var(--color-own); stroke: var(--color-accent); margin: var(--my-gap) }",
      ),
    ).toEqual(["--color-primary"]);
  });

  it("stays fast on hostile input", () => {
    const start = performance.now();
    for (const css of [
      "/*".repeat(50_000),
      `${"a:b ".repeat(25_000)}{`,
      `font-size:${"1".repeat(99_000)}`,
      `color:${"rgb(".repeat(24_000)}`,
    ])
      checkCss(dna, css);
    expect(performance.now() - start).toBeLessThan(2_000);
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
