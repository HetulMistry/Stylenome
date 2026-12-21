import { expect, it, vi } from "vitest";
import { scanSite } from "../../packages/core/src/site.js";

// Each page only links to the next, so reaching the end requires recursive discovery.
vi.mock("@stylenome/browser", () => ({
  watchContent: vi.fn(),
  withPublicSite: (
    run: (context: unknown, budgetSpent: () => boolean) => unknown,
  ) =>
    run(
      {
        newPage: async () => ({
          on: vi.fn(),
          href: "",
          url() {
            return this.href;
          },
          setViewportSize: vi.fn(),
          waitForTimeout: vi.fn(),
          evaluate(_fn: unknown, count?: number) {
            if (!count) return [];
            const n = Number(new URL(this.href).searchParams.get("page") ?? 1);
            return {
              css: "",
              links: n < 42 ? ["/?page=" + (n + 1), "/private", "/"] : [],
            };
          },
        }),
      },
      () => false,
    ),
}));
vi.mock("../../packages/core/src/visit.js", () => ({
  discover: () => ({
    robots: { disallow: ["/private"], allow: [] },
    listed: [],
  }),
  async visit(page: { href: string }, href: string) {
    page.href = href;
    return { status: new URL(href).pathname === "/" ? 200 : 404 };
  },
}));
vi.mock("../../packages/core/src/themes.js", () => ({
  readThemes: () => ({}),
}));
vi.mock("@stylenome/dna", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@stylenome/dna")>()),
  analyzeSite: (input: unknown) => input,
}));

it("walks all 42 linked pages by default and respects a smaller explicit budget", async () => {
  const url = "https://site.example/";
  const progress = vi.fn();
  const { dna } = await scanSite({ url, progress });
  expect(progress).toHaveBeenCalledWith(
    expect.objectContaining({
      scanned: 41,
      discovered: 42,
      recent: ["/?page=41", "/?page=40", "/?page=39"],
    }),
  );
  expect(dna.coverage.scanned).toBe(42);
  expect(dna.pages.at(-1)?.path).toBe("/?page=42");
  expect(dna.coverage.discovered).toBe(42);
  const limited = await scanSite({ url, maxPages: 6 });
  expect(limited.dna.coverage.scanned).toBe(6);
  expect(limited.dna.coverage.notes.join(" ")).toContain("limit");
});
