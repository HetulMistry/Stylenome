import { expect, test } from "@playwright/test";
import { readdirSync } from "node:fs";
import sharp from "sharp";

const site = process.env.PUBLIC_STYLENOME_SITE_URL;
const guides = readdirSync("apps/web/src/pages/guides")
  .filter((file) => file.endsWith(".md"))
  .map((file) => `/guides/${file.slice(0, -3)}/`);
const hosted = process.env.PUBLIC_STYLENOME_OPEN_SIGNUP === "1";
const accounts = ["/login/", "/signup/"];
const pages = [
  "/",
  "/guides/",
  ...guides,
  "/about/",
  "/privacy/",
  "/terms/",
  ...(hosted ? accounts : []),
];

test("direct links serve the correct screen before hydration", async ({
  request,
}) => {
  const routes = [
    ["/", "Open-source design system extractor for websites - Stylenome"],
    ["/guides/", "Website design extraction guides - Stylenome"],
    [
      "/guides/website-to-markdown/",
      "Save a whole website as Markdown - Stylenome",
    ],
    ["/login", "Log in - Stylenome"],
    ["/signup", "Sign up - Stylenome"],
    ["/forgot", "Reset your password - Stylenome"],
    ["/password", "Choose a password - Stylenome"],
    ["/welcome", "Get started - Stylenome"],
    ["/scan?id=fixture", "Scan a website - Stylenome"],
    ["/app", "Dashboard - Stylenome"],
    ["/dashboard?tab=library", "Dashboard - Stylenome"],
    ["/dashboard/fixture", "Design - Stylenome"],
  ] as const;

  for (const [path, title] of routes) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toContain("<main");
  }
});

test("Guides falls back to the homepage in a fresh tab", async ({ page }) => {
  await page.goto("/guides/");
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(page).toHaveURL("/");
});

test("the footer links to both policies", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Terms and conditions", "Privacy policy"]) {
    await page.locator("footer").getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  }
});

test("only public pages of the hosted site allow the visit counter", async ({
  request,
}) => {
  const allowed = async (path: string) =>
    (await request.get(path))
      .headers()
      ["content-security-policy"]?.includes("static.cloudflareinsights.com");
  for (const path of ["/", "/about/", "/guides/", "/privacy/", "/terms/"])
    expect(await allowed(path), path).toBe(hosted);
  for (const path of ["/login/", "/signup/", "/scan/", "/admin/", "/password/"])
    expect(await allowed(path), path).toBe(false);
});

test("only public content can opt into indexing", async ({ request }) => {
  const privatePaths = [
    ...(site && hosted ? [] : accounts),
    "/forgot",
    "/password",
    "/welcome",
    "/scan",
    "/app",
    "/dashboard",
    "/dashboard/fixture",
    "/missing",
  ];
  if (!site) privatePaths.push(...pages);
  for (const path of privatePaths) {
    const html = await (await request.get(path)).text();
    expect(html, path).toContain('<meta name="robots" content="noindex">');
    expect(html, path).not.toContain('rel="canonical"');
    expect(html, path).not.toContain('property="og:');
    expect(html, path).not.toContain("application/ld+json");
  }
  const robots = await (await request.get("/robots.txt")).text();
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const llms = await request.get("/llms.txt");
  expect(llms.headers()["content-type"]).toBe("text/plain; charset=utf-8");
  if (!site) {
    expect(await llms.text()).toBe("# Stylenome\n");
    for (const guide of guides)
      expect((await request.get(`${guide.slice(0, -1)}.md`)).status()).toBe(
        404,
      );
    expect(robots).not.toContain("Sitemap");
    expect(await sitemap.text()).not.toContain("<loc>");
  } else {
    expect(robots).toContain(`Sitemap: ${new URL("/sitemap.xml", site)}`);
  }
});

test.describe("public build", () => {
  test.use({ javaScriptEnabled: false });
  test("sitemap, canonical links and metadata agree before hydration", async ({
    page,
  }) => {
    test.skip(!site, "Requires a public build");
    await page.goto("/sitemap.xml");
    const urls = pages.map((path) => new URL(path, site).href);
    expect((await page.locator("loc").allTextContents()).sort()).toEqual(
      [...urls].sort(),
    );
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    const images = new Set<string>();
    for (const url of urls) {
      const response = await page.goto(new URL(url).pathname);
      expect(response?.status(), url).toBe(200);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        "max-image-preview:large",
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        url,
      );
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
        "content",
        url,
      );
      const title = await page.title();
      const description = await page
        .locator('meta[name="description"]')
        .getAttribute("content");
      expect(description).toBeTruthy();
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
        "content",
        title,
      );
      await expect(
        page.locator('meta[property="og:description"]'),
      ).toHaveAttribute("content", description!);
      const image = new URL(
        (await page
          .locator('meta[property="og:image"]')
          .getAttribute("content"))!,
      );
      expect(image.origin).toBe(new URL(site!).origin);
      const file = await page.request.get(image.pathname);
      expect(file.headers()["content-type"], image.href).toBe("image/png");
      const body = await file.body();
      // Some chat apps drop a preview over 300 KB.
      expect(body.length, image.href).toBeLessThan(300_000);
      expect(await sharp(body).metadata()).toMatchObject({
        width: 1200,
        height: 630,
      });
      images.add(image.href);
      titles.add(title);
      descriptions.add(description!);
      const schema = await page
        .locator('script[type="application/ld+json"]')
        .textContent();
      expect(JSON.parse(schema!)["@graph"][0].url).toBe(url);
    }
    expect(titles.size).toBe(urls.length);
    expect(descriptions.size).toBe(urls.length);
    // Every page that is not a guide shares one.
    expect(images.size).toBe(guides.length + 1);
  });
});

test("llms.txt leads to a Markdown copy of every guide", async ({
  request,
}) => {
  test.skip(!site, "Requires a public build");
  const llms = await (await request.get("/llms.txt")).text();
  const linked = [...llms.matchAll(/\]\((\/[^)]*)\)/g)].map(
    ([, path]) => path!,
  );
  const copies = guides.map((path) => `${path.slice(0, -1)}.md`);
  expect(linked).toEqual(expect.arrayContaining(copies));
  for (const path of linked)
    expect((await request.get(path)).status(), path).toBe(200);
  for (const [index, copy] of copies.entries()) {
    const response = await request.get(copy);
    expect(response.headers()["content-type"]).toBe(
      "text/markdown; charset=utf-8",
    );
    const text = await response.text();
    expect(text).toMatch(/^# .+\n\n> .+\n/);
    expect(text).not.toContain("](/");
    const html = await (await request.get(guides[index]!)).text();
    expect(html).toContain(
      `<link rel="alternate" href="${copy}" type="text/markdown">`,
    );
    expect(html).toContain('<link rel="describedby" href="/llms.txt"');
  }
});

test("an unknown address answers 404 with a way back", async ({ page }) => {
  const response = await page.goto("/missing");
  expect(response?.status()).toBe(404);
  await page
    .getByRole("main")
    .getByRole("link", { name: "read the guides" })
    .click();
  await expect(page).toHaveURL(/\/guides\/$/);
  for (const link of await page.locator(".guide-list a").all()) {
    const answer = await page.request.get((await link.getAttribute("href"))!);
    expect(answer.status()).toBe(200);
  }
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(page).toHaveURL("/missing");
});

test("the 404 page scans itself and keeps its extras reversible", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/missing");
  const board = page.getByRole("region", { name: "Scan of this 404 page" });
  const note = board.locator(".artboard-note");
  const beam = board.getByRole("slider", { name: "Scan position" });
  const wheel = board.getByRole("button", { name: "Turn the swatch wheel" });
  await expect(board.locator(".artboard-name")).toHaveText("/missing");

  await beam.focus();
  await page.keyboard.press("ArrowRight");
  await expect(note).toContainText(".four › stroke: rgb(");
  const box = (await beam.boundingBox())!;
  const at = (position: number) => box.x + 22 + (box.width - 44) * position;
  await page.mouse.move(at(0.1), box.y + 20);
  await page.mouse.down();
  await page.mouse.move(at(0.4), box.y + 20);
  await page.mouse.up();
  await expect(note).toHaveText(".wheel rect › fill: rgb(41, 100, 255)");

  for (let turn = 0; turn < 3; turn++) {
    await wheel.click({ position: { x: box.width * 0.25, y: 150 } });
  }
  await expect(note).toHaveText("Printer out of ink");

  await board.getByRole("button", { name: "Scan this page" }).click();
  await expect(note).toHaveText("1 page scanned, 0 pages found");
  await expect(wheel).toBeDisabled();
  await beam.focus();
  await page.keyboard.press("Home");
  await expect(wheel).toBeEnabled();

  const hex = board.getByRole("button", { name: "#404" });
  await page.keyboard.type("404");
  await expect(hex).toHaveAttribute("aria-pressed", "true");
  await hex.click();
  await expect(hex).toHaveAttribute("aria-pressed", "false");

  await page.setViewportSize({ width: 320, height: 700 });
  const fit = (await board.boundingBox())!;
  expect(fit.x + fit.width).toBeLessThanOrEqual(320);
});

test("using the 404 beam interrupts its opening pass", async ({ page }) => {
  await page.goto("/missing");
  const board = page.getByRole("region", { name: "Scan of this 404 page" });
  const beam = board.getByRole("slider", { name: "Scan position" });
  await expect(board.locator(".artboard-note")).toContainText(".wheel rect");
  await beam.press("ArrowRight");
  const parked = await beam.inputValue();
  await page.waitForTimeout(300);
  await expect(beam).toHaveValue(parked);
  await expect(board.locator(".artboard-note")).toHaveAttribute(
    "aria-live",
    "polite",
  );
});
