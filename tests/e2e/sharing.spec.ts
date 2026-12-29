import { expect, test } from "@playwright/test";

const design = {
  id: "one",
  kind: "scan",
  name: "Studio",
  url: "https://example.test/",
  status: "completed",
  saved: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  palette: ["#294dc4"],
  font: "Arial",
  link: "http://127.0.0.1:4000/api/v1/dna/one/DESIGN.md",
  thumbnail: null,
};
const link = "http://127.0.0.1:4000/api/v1/share/token/";

for (const fails of [false, true])
  test(`a card's menu ${fails ? "says when a link was not made" : "makes a link that people can open"}`, async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    let share: object | null = null;
    await page.route("**/api/v1/**", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.endsWith("/session"))
        return route.fulfill({
          json: { email: "a@example.test", name: "A", devLogin: null },
        });
      if (!pathname.endsWith("/library/one/share"))
        return route.fulfill({ json: [{ ...design, share }] });
      if (fails)
        return route.fulfill({
          status: 409,
          json: { code: "NOT_READY", message: "Not finished yet." },
        });
      share = { createdAt: design.createdAt, link: `${link}DESIGN.md` };
      return route.fulfill({ json: share });
    });
    await page.goto("/dashboard?tab=library");
    const more = page.getByRole("button", { name: "More actions for Studio" });
    await more.click();
    const item = (name: string) => page.getByRole("menuitem", { name });
    await item("Create share link").click();
    if (fails) {
      await expect(item("Copy failed")).toBeVisible();
      await expect(page.getByRole("alert")).toHaveText("Not finished yet.");
      return;
    }
    await expect(item("Copied")).toBeVisible();
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    expect(await copied()).toBe(`${link}preview.html`);
    await expect(page).toHaveURL("/dashboard?tab=library");

    // The next time, the menu has the link itself.
    await page.keyboard.press("Escape");
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await expect(async () => {
      await more.click();
      await item("Copy design link").click({ timeout: 500 });
    }).toPass();
    await expect.poll(copied).toBe(`${link}preview.html`);
  });
