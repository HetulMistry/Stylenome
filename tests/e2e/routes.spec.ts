import { expect, test } from "@playwright/test";

test("direct links serve the correct screen before hydration", async ({
  request,
}) => {
  const routes = [
    ["/", "Stylenome - Website design extraction"],
    ["/login", "Log in - Stylenome"],
    ["/signup", "Sign up - Stylenome"],
    ["/scan?id=fixture", "Scan a website - Stylenome"],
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
