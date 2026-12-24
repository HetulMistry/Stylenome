import { expect, test } from "@playwright/test";

const current = {
  id: "a".repeat(64),
  current: true,
  createdAt: "2026-01-03T09:00:00Z",
  expiresAt: "2026-01-10T09:00:00Z",
};
const older = {
  id: "b".repeat(64),
  current: false,
  createdAt: "2026-01-02T09:00:00Z",
  expiresAt: "2026-01-09T09:00:00Z",
};

for (const mobile of [false, true]) {
  test(
    "manages active sessions on " + (mobile ? "mobile" : "desktop"),
    async ({ page }) => {
      await page.setViewportSize(
        mobile ? { width: 320, height: 640 } : { width: 1280, height: 800 },
      );
      await page.emulateMedia({
        colorScheme: mobile ? "dark" : "light",
        reducedMotion: "reduce",
      });
      let signedIn = true;
      let sessions = [current, older];
      const changes: string[] = [];
      let fail = true;
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.slice("/api/v1".length);
        if (request.method() === "POST") changes.push(path);
        if (path === "/auth/session")
          return route.fulfill({
            json: {
              name: "Sample account",
              email: signedIn ? "sample@example.test" : null,
              devLogin: null,
            },
          });
        if (path === "/auth/sessions") {
          if (fail) {
            fail = false;
            return route.fulfill({
              status: 503,
              json: { message: "Sessions unavailable." },
            });
          }
          return route.fulfill({ json: sessions });
        }
        if (path === "/auth/sessions/" + older.id + "/revoke")
          sessions = [current];
        if (path === "/auth/logout-all") signedIn = false;
        return route.fulfill({ json: [] });
      });
      await page.goto("/app");
      // Key presses before hydration are lost.
      await expect(
        page.locator("astro-island:has(.session-trigger)"),
      ).not.toHaveAttribute("ssr");
      const button = (name: string | RegExp) =>
        page.getByRole("button", { name, exact: typeof name === "string" });
      if (mobile) await button("Open navigation").click();
      const trigger = button("Active sessions");
      await trigger.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Active sessions" });
      await expect(dialog.getByRole("alert")).toContainText(
        "Sessions unavailable.",
      );
      await button("Retry").click();
      await expect(dialog.getByText("This session")).toBeVisible();
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await trigger.click();
      await button(/^End session started/).click();
      await button("Cancel").click();
      expect(changes).toEqual([]);
      await button(/^End session started/).click();
      await button("Confirm end session").click();
      await expect(dialog.getByText("Other session")).toHaveCount(0);
      await expect(dialog.getByRole("status")).toHaveText("Session ended.");
      await button("Log out everywhere").click();
      expect(changes).toEqual(["/auth/sessions/" + older.id + "/revoke"]);
      await button("Confirm logout").click();
      await expect(page).toHaveURL(/\/login\/?$/);
      expect(changes.at(-1)).toBe("/auth/logout-all");
    },
  );
}
