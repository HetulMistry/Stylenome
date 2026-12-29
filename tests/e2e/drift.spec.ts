import { expect, test } from "@playwright/test";

const change = {
  group: "Color",
  token: "accent",
  kind: "changed",
  before: "#253fbd",
  after: "#c4452d",
  drift: true,
  difference: "Color distance 28.4",
  evidence: {
    before: { uses: 12, seen: ["button background (5)"] },
    after: { uses: 1, seen: ["--brand"] },
  },
};
const side = (day: number) => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "Example",
  url: "https://example.com/",
  capturedAt: `2026-01-0${day}T00:00:00.000Z`,
  pages: 3,
  screenshots: [
    { url: `/api/v1/dna/one/${day}.jpg`, path: "/", width: 1440 },
    { url: `/api/v1/dna/one/only-${day}.jpg`, path: `/${day}`, width: 1440 },
  ],
});

for (const width of [1280, 375]) {
  test(`shares, revokes and compares a scan at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    let share: object | null = null;
    let failing = true;
    let schedule: object | null = null;
    const compared: string[] = [];
    await page.route("http://127.0.0.1:4000/api/v1/**", (route) => {
      const { pathname, search } = new URL(route.request().url());
      const headers = {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      };
      if (pathname.endsWith("/share"))
        share = {
          createdAt: "2026-01-03T00:00:00.000Z",
          link: "http://127.0.0.1:4000/api/v1/share/token/DESIGN.md",
          mcp: "http://127.0.0.1:4000/api/v1/share/token/mcp",
        };
      if (pathname.endsWith("/revoke")) share = null;
      if (pathname.endsWith("/schedule")) {
        const { every } = route.request().postDataJSON();
        schedule = every && { every, nextAt: "2026-01-09T00:00:00.000Z" };
      }
      if (pathname.endsWith("/compare")) {
        compared.push(search);
        if (failing)
          return route.fulfill({
            status: 404,
            headers,
            json: { code: "NOT_FOUND", message: "Gone.", requestId: "1" },
          });
      }
      const item = {
        id: "one",
        name: "Example",
        url: "https://example.com/",
        createdAt: "2026-01-02T00:00:00.000Z",
        previousAt: "2026-01-01T00:00:00.000Z",
        versions: [
          { id: "previous", capturedAt: "2026-01-01T00:00:00.000Z" },
          { id: "oldest", capturedAt: "2025-12-01T00:00:00.000Z" },
        ],
        schedule,
        changes: schedule ? { tokens: 1, screenshots: 1, compared: 2 } : null,
        kind: "scan",
        status: "completed",
        markdown: "Design",
        link: "/api/v1/dna/one/DESIGN.md",
        share,
        palette: [],
        colors: [],
        type: [],
        screenshots: [],
        pages: [],
      };
      return route.fulfill({
        headers,
        json: pathname.endsWith("/session")
          ? { email: "a@example.test", name: "A", devLogin: null }
          : pathname.endsWith("/compare")
            ? {
                version: 1,
                before: side(1),
                after: side(2),
                changes: [
                  change,
                  {
                    ...change,
                    token: "#eeeeee",
                    kind: "removed",
                    drift: false,
                  },
                ],
                unchanged: 30,
                visual: [
                  {
                    path: "/",
                    width: 1440,
                    changed: 0.125,
                    regions: [{ left: 0, top: 0.5, width: 1, height: 0.1 }],
                  },
                ],
                notes: ["The earlier scan read fewer pages."],
              }
            : pathname.endsWith("/library")
              ? [item, { ...item, id: "two", name: "Older" }]
              : item,
      });
    });
    await page.goto("/dashboard/one");

    const link = page.getByLabel("Design file link");
    await expect(page.getByText(/Only you can open this design/)).toBeVisible();
    await expect(link).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "DESIGN.md", exact: true }),
    ).toHaveAttribute(
      "href",
      "http://127.0.0.1:4000/api/v1/dna/one/DESIGN.md?download",
    );
    await page.getByRole("button", { name: "Create share link" }).click();
    await expect(link).toHaveValue(/\/share\/token\/DESIGN\.md$/);
    await expect(page.getByLabel("Page link")).toHaveValue(
      /\/share\/token\/preview\.html$/,
    );
    await page.getByRole("button", { name: "Revoke links" }).click();
    await expect(link).toBeVisible();
    await page.getByRole("button", { name: "Confirm revoke" }).click();
    await expect(link).toHaveCount(0);

    const repeat = page.getByRole("region", { name: "Repeat this scan" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await repeat.getByLabel("Scan again").focus();
    await page.keyboard.press("ArrowDown");
    // The last option extends over the next report card.
    await page.getByRole("option", { name: "Every week" }).click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(repeat).toContainText(
      "found 1 drifted token, and 1 of 2 screenshots changed",
    );
    await expect(repeat.getByRole("status")).toContainText("Next scan after");

    const drift = page.getByRole("region", { name: "Token drift" });
    const choice = drift.getByLabel("Compare with an earlier scan");
    await choice.focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("option", { name: /Before the last rescan/ }).click();
    await expect(drift.getByRole("alert")).toContainText("Gone.", {
      timeout: 15_000,
    });
    failing = false;
    await choice.focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("option", { name: /Earlier version/ }).click();
    await expect(drift.getByRole("status")).toBeVisible();
    expect(compared.at(-1)).toBe("?with=oldest");
    await choice.focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("option", { name: /Older/ }).click();
    await expect(drift.getByRole("status")).toHaveText(
      "1 token drifted, 1 smaller difference, 30 unchanged",
    );
    expect(compared[0]).toBe("?with=previous");
    expect(compared.at(-1)).toBe("?with=two");
    for (const text of [
      "#253fbd",
      "#c4452d",
      "button background (5)",
      "1 element",
    ])
      await expect(drift.getByText(text, { exact: true })).toBeVisible();
    await expect(drift.getByText("#eeeeee")).toHaveCount(0);
    await drift
      .getByRole("button", { name: "Show smaller differences" })
      .click();
    await expect(drift.getByText("#eeeeee")).toBeVisible();
    await drift.getByText("Compare 1 screenshot, 1 looks different").click();
    await expect(drift.getByText("12.5% of the page looks")).toBeVisible();
    await expect(drift.locator(".shot-frame i")).toHaveCount(1);
    await expect(drift.getByRole("img")).toHaveCount(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}
