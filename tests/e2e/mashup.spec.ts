import { expect, test } from "@playwright/test";

test("reviews a prompt change before applying it and preserves manual edits", async ({
  page,
  baseURL,
}) => {
  const items = ["Alpine", "Coast"].map((name, i) => ({
    name,
    id: String(i),
    link: "fixture",
    palette: ["#132432", "#335566"],
  }));
  let sourceLoads = 0;
  let resume = () => {};
  const delayed = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": baseURL!,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "content-type",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    const respond = (json: unknown) => route.fulfill({ headers, json });
    if (url.endsWith("/session"))
      return respond({ name: "Reviewer", email: "fixture@example.com" });
    if (url.endsWith("/library")) return respond(items);
    if (url.endsWith("/suggest")) {
      const { draft, mode } = req.postDataJSON();
      if (mode === "suggest") await delayed;
      if (mode === "edit")
        return respond({
          draft: { ...draft, radius: 0 },
          reason: "Square edges.",
        });
      const directions = [
        "North Shore",
        "Cliff",
        "Grove",
        "Alpine",
        "Ocean",
      ].map((name, i) => ({
        origin: "ai",
        draft: {
          ...draft,
          name,
          radius: 12 + i * 3,
          gap: 12 + i,
          accent: ["#335566", "#bc4c26", "#357065", "#552b78", "#2048b5"][i],
        },
        reason: "Use the coastal palette.",
      }));
      return respond({ ...directions[0], directions, notice: "AI is off." });
    }
    if (url.endsWith("/mashups/page"))
      return respond({
        html: `<p>Radius ${req.postDataJSON().radius}</p>`,
      });
    if (url.endsWith("/sources")) {
      sourceLoads++;
      const source = {
        colors: { accent: "#335566" },
        dark: null,
        body: "Arial",
        heading: "Georgia",
        size: 40,
        mobileSize: 26,
        weight: 600,
        gap: 12,
        radius: 12,
        cardRadius: 16,
        depth: "borders",
        components: ["button"],
        breakpoints: [768],
        warnings: [],
        duration: 180,
      };
      return respond({ "0": source, "1": { ...source, heading: "Arial" } });
    }
    return route.abort();
  });
  await page.goto("/dashboard?tab=mashup");
  const name = page.locator("#mashup-name");
  await expect(name).toHaveValue("North Shore");
  const cards = page.locator(".mix-option");
  await expect(cards).toHaveCount(5);
  await cards.nth(4).click();
  await expect(name).toHaveValue("Ocean");
  await expect(page.locator(".mix-action")).toHaveCSS("border-radius", "24px");
  await expect(page.getByText("AI is off.")).toBeVisible();
  const sample = page.getByTitle("Sample page in this design");
  await expect(sample).toHaveAttribute("sandbox", "allow-scripts");
  await expect(sample.contentFrame().getByText("Radius 24")).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(name).toHaveValue("North Shore");
  await name.fill("My notes");
  await page.getByLabel("Edit with AI").fill("Square corners");
  await page.getByText("Preview edit", { exact: true }).click();
  const button = page.locator(".mix-action");
  await expect(button).toHaveCSS("border-radius", "0px");
  await page.getByText("Show original").click();
  await expect(button).toHaveCSS("border-radius", "12px");
  await page.getByText("Show suggestion").click();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(name).toHaveValue("My notes");
  await expect(button).toHaveCSS("border-radius", "0px");
  await page.locator("#mix-radius").press("ArrowRight");
  await expect(button).toHaveCSS("border-radius", "1px");
  await page.locator("#mix-radius").evaluate((input) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    if (!setter) throw new Error("Missing input value setter");
    for (const value of [8, 10, 14, 1]) {
      setter.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (
        document.querySelector<HTMLElement>(".mix-action")?.style
          .borderRadius !==
        value + "px"
      )
        throw new Error("Frame lag");
    }
  });
  expect(sourceLoads).toBe(1);
  await page.getByRole("button", { name: "Suggest 5 designs" }).click();
  await name.fill("Keep this edit");
  resume();
  await expect(page.getByText(/Your edits are intact/)).toBeVisible();
  await expect(name).toHaveValue("Keep this edit");
  await expect(button).toHaveCSS("border-radius", "1px");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(button).toHaveCSS("transition-duration", "0s");
  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({
      colorScheme: width === 375 || width === 1280 ? "dark" : "light",
    });
    expect(
      await page
        .locator(".mashup")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});

test("selects indexed websites and restricts the draft to those designs", async ({
  page,
  baseURL,
}) => {
  const items = ["Alpine", "Coast", "Forest", "Waiting"].map((name, i) => ({
    name,
    id: String(i),
    kind: "scan",
    saved: true,
    createdAt: "2026-01-01",
    url: "https://" + name + ".example",
    link: i === 3 ? null : "fixture",
    status: i === 3 ? "queued" : "completed",
    palette: ["#123456"],
  }));
  const previews: string[][] = [];
  const candidates: string[][] = [];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const headers = {
      "Access-Control-Allow-Origin": baseURL!,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "content-type",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    const path = new URL(req.url()).pathname;
    const respond = (json: unknown) => route.fulfill({ headers, json });
    if (path.endsWith("/session"))
      return respond({ name: "Reviewer", email: "fixture@example.com" });
    if (path.endsWith("/library")) return respond(items);
    if (path.endsWith("/sources")) {
      previews.push(req.postDataJSON().ids);
      return respond({});
    }
    if (path.endsWith("/suggest")) {
      const body = req.postDataJSON();
      candidates.push(body.candidates);
      return respond({ draft: body.draft, reason: "Fixture" });
    }
    return route.abort();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pick = (name: string) =>
    page.getByLabel("Select " + name + " for mashup");
  const all = page.getByRole("button", { name: "Select all", exact: true });
  const none = page.getByRole("button", { name: "Deselect all", exact: true });
  const checked = page.locator(".mix-check input:checked");
  async function checkRanges() {
    await expect(none).toBeDisabled();
    await pick("Forest").click();
    await pick("Alpine").click({ modifiers: ["Shift"] });
    await expect(checked).toHaveCount(3);
    await pick("Coast").click({ modifiers: ["Shift"] });
    await expect(pick("Alpine")).not.toBeChecked();
    await expect(checked).toHaveCount(2);
    await all.click();
    await expect(checked).toHaveCount(3);
    await expect(all).toBeDisabled();
    await none.click();
    await expect(checked).toHaveCount(0);
  }
  for (const tab of ["history", "library"]) {
    await page.setViewportSize({
      width: tab === "history" ? 375 : 1280,
      height: 900,
    });
    await page.goto("/dashboard?tab=" + tab);
    await expect(pick("Coast")).toBeVisible();
    await expect(page.getByText("Select", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Mash up selected")).toHaveCount(0);
    if (tab === "history") {
      const start = page.getByRole("button", { name: "New scan" });
      const search = page.getByLabel("Filter scan history");
      await search.fill("Coast");
      await expect(page.locator(".history li")).toHaveCount(1);
      await search.clear();
      for (const width of [1280, 1051, 768, 375]) {
        await page.setViewportSize({ width, height: 900 });
        const nav = page.getByRole("navigation", { name: "Dashboard" });
        const openMenu = page.getByRole("button", { name: "Open navigation" });
        if (width <= 1050) {
          await expect(page.locator(".rail-toggle")).toBeHidden();
          await expect(nav).toBeHidden();
          await openMenu.click();
        }
        await expect(
          nav.getByRole("link", { name: "Scan history" }),
        ).toHaveAttribute("aria-current", "page");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        if (width <= 1050) {
          await page.keyboard.press("Escape");
          await expect(openMenu).toBeFocused();
          await expect(nav).toBeHidden();
        } else {
          await expect(openMenu).toBeHidden();
          const collapse = page.getByRole("button", {
            name: "Collapse sidebar",
          });
          const expand = page.getByRole("button", { name: "Expand sidebar" });
          await collapse.click();
          await expect(expand).toHaveAttribute("aria-expanded", "false");
          await expect(expand.locator(".rail-mark")).toBeVisible();
          await expand.hover();
          await expect(expand.locator(".rail-expand")).toBeVisible();
          await expect(expand.locator(".rail-collapse")).toBeHidden();
          await expand.click();
          await collapse.click();
          await expect(
            nav.getByRole("link", { name: "Library" }),
          ).toBeVisible();
          await expect(
            page.getByRole("button", { name: "Log out" }),
          ).toBeVisible();
          await page.reload();
          await expect(expand).toBeVisible();
          await expand.press("Enter");
          await expect(collapse).toHaveAttribute("aria-expanded", "true");
        }
        await start.click();
        await expect(page.getByLabel("Website address")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(start).toBeFocused();
        const rows = await page.locator(".history li").evaluateAll((items) =>
          items.map((item) => {
            const name = item.querySelector("a")!.getBoundingClientRect();
            const status = item.querySelector("small")!.getBoundingClientRect();
            return [
              name.left - item.getBoundingClientRect().left,
              name.left - status.left,
            ];
          }),
        );
        for (const [offset, difference] of rows) {
          // Account for row padding, checkbox, and thumbnail columns.
          expect(offset).toBeLessThanOrEqual(width <= 760 ? 96 : 120);
          expect(difference).toBe(0);
        }
      }
    }
    await checkRanges();
    if (tab === "library") {
      const filter = page.getByLabel("Filter the library");
      await filter.fill("Coast");
      await all.click();
      await filter.fill("");
      await expect(checked).toHaveCount(1);
      await none.click();
    }
    await pick("Coast").press("Space");
    await expect(pick("Coast")).toBeFocused();
    await expect(pick("Waiting")).toHaveCount(0);
    await expect(page.getByText("Mash up selected")).toBeDisabled();
    await pick("Forest").check();
    await page.getByText("Mash up selected").click();
    await expect(page.locator("#mashup-name")).toBeVisible();
    await page.locator(".mix-picker summary").click();
    await expect(pick("Coast")).toBeChecked();
    await none.click();
    await checkRanges();
    await pick("Forest").check();
    await page.getByLabel("Filter mashup sources").fill("Alpine");
    await expect(pick("Forest")).toHaveCount(0);
    await pick("Alpine").check();
    expect(
      await page
        .locator(".mix-picker")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.getByText("Start new draft", { exact: true }).click();
    await expect(page.locator("#mashup-name")).toBeVisible();
    await expect.poll(() => candidates.at(-1)).toEqual(["0", "2"]);
    await expect.poll(() => previews.at(-1)).toEqual(["0", "2"]);
  }
  expect(previews).toEqual([
    ["1", "2"],
    ["0", "2"],
    ["1", "2"],
    ["0", "2"],
  ]);
  expect(candidates).toEqual(previews);
  await page.goto("/dashboard?tab=mashup&source=0&source=missing");
  await expect(page.getByText(/Some selected designs/)).toBeVisible();
  await expect(page.locator("#mashup-name")).toHaveCount(0);
});

test("resizes the sidebar and keeps the collapsed controls accessible at short heights", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const headers = {
      "Access-Control-Allow-Origin": baseURL!,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "content-type",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/session"))
      return route.fulfill({
        headers,
        json: { name: "Reviewer", email: "fixture@example.com" },
      });
    if (path.endsWith("/library")) return route.fulfill({ headers, json: [] });
    return route.abort();
  });
  await page.goto("/dashboard?tab=history");
  await expect(
    page.getByRole("heading", { name: "Scan history" }),
  ).toBeVisible();
  const toggle = page.locator(".rail-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const sidebar = page.locator(".dashboard-sidebar");
  const handle = page.getByRole("separator", { name: "Sidebar width" });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 7, 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 67, 300, { steps: 6 });
  await page.mouse.up();
  await expect(sidebar).toHaveCSS("width", "300px");
  await expect(handle).not.toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/dashboard?tab=history");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(handle).toHaveAttribute("aria-valuenow", "300");
  await expect(sidebar).toHaveCSS("width", "300px");
  await handle.dblclick();
  await expect(sidebar).toHaveCSS("width", "72px");
  await expect(handle).not.toBeFocused();
  const profile = sidebar.locator(".account-initial");
  const nav = sidebar.getByRole("navigation");
  const linkCenters = () =>
    nav.locator("a svg").evaluateAll((icons) =>
      icons.map((icon) => {
        const box = icon.getBoundingClientRect();
        return box.top + box.height / 2;
      }),
    );
  // Right after the click, every control must still be where it was.
  const toggleInPlace = async () => {
    const [before, after] = await sidebar.evaluate((el) => {
      const places = () =>
        Array.from(
          el.querySelectorAll(
            "nav svg, .theme-toggle, .theme-palette, .account-bar button, .account-initial",
          ),
          (control) => {
            const { x, y } = control.getBoundingClientRect();
            return [x, y];
          },
        );
      const before = places();
      el.querySelector<HTMLElement>(".rail-toggle")!.click();
      return [before, places()];
    });
    expect(after).toEqual(before);
  };
  for (const [width, height] of [
    [1366, 684],
    [1518, 760],
    [1920, 1080],
    [1366, 600],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(profile).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => nav.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBe(0);
    const centers = await sidebar
      .locator(
        ".rail-mark svg, nav a svg, .theme-toggle, .theme-palette, .account-bar button, .account-initial",
      )
      .evaluateAll((icons) =>
        icons.map((icon) => {
          const box = icon.getBoundingClientRect();
          return box.left + box.width / 2;
        }),
      );
    for (const x of centers) expect(Math.abs(x - 36)).toBeLessThan(1);
    const rows = await linkCenters();
    const gaps = rows.slice(1).map((y, i) => y - rows[i]!);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    if (height === 1080) {
      await toggleInPlace();
      await expect(sidebar).toHaveCSS("width", "300px");
      expect(await linkCenters()).toEqual(rows);
      await toggleInPlace();
      await expect(sidebar).toHaveCSS("width", "72px");
    }
  }
  await page.setViewportSize({ width: 1280, height: 440 });
  const before = await profile.boundingBox();
  await nav.getByRole("link", { name: "Guides" }).focus();
  await expect(nav.getByRole("link", { name: "Guides" })).toBeInViewport({
    ratio: 1,
  });
  expect(await profile.boundingBox()).toEqual(before);
  await expect(profile).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await toggle.click();
  await expect(sidebar).toHaveCSS("width", "300px");
  await page.locator(".sidebar-brand .wordmark").click();
  await expect(page).toHaveURL("/app");
  await expect(sidebar).toHaveCSS("width", "300px");
  await handle.press("ArrowRight");
  await expect(sidebar).toHaveCSS("width", "308px");
  await handle.dblclick({ modifiers: ["Shift"] });
  await expect(sidebar).toHaveCSS("width", "240px");
  await handle.press("End");
  await expect(sidebar).toHaveCSS("width", "360px");
  await handle.press("Home");
  await expect(sidebar).toHaveCSS("width", "240px");
  await handle.press("Enter");
  await expect(handle).toBeFocused();
  await expect(sidebar).toHaveCSS("width", "72px");
  await page.keyboard.press("Enter");
  await expect(sidebar).toHaveCSS("width", "240px");
  await toggle.press("Enter");
  await expect(sidebar).toHaveCSS("width", "72px");
  await toggle.press("Enter");
  await expect(sidebar).toHaveCSS("width", "240px");
  await toggle.click();
  await expect(toggle).not.toBeFocused();
  await expect(sidebar).toHaveCSS("width", "72px");
  await sidebar.getByRole("link", { name: "Guides" }).click();
  await expect(page).toHaveURL("/guides/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Guides");
  await page
    .getByRole("button", { name: "Go back", exact: true })
    .press("Enter");
  await expect(page).toHaveURL("/app");
  await expect(sidebar).toHaveCSS("width", "72px");
});
