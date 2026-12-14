/**
 * Making content that waits for scrolling, clicks or animation show itself.
 * Functions sent to the page must not reference anything outside their bodies.
 */
import type { BrowserContext, Page } from "playwright";

/** Text that appeared on the page at any moment, kept for the scraper. */
export const recordedText = "__stylenomeText";

/** Installs the page hooks. Call before the first page is opened. */
export async function watchContent(context: BrowserContext) {
  await context.addInitScript((key) => {
    // Reveal-on-scroll effects may play, but never play backwards.
    const Native = window.IntersectionObserver;
    if (Native)
      window.IntersectionObserver = class extends Native {
        constructor(
          callback: IntersectionObserverCallback,
          options?: IntersectionObserverInit,
        ) {
          super((entries, observer) => {
            const shown = entries.filter((entry) => entry.isIntersecting);
            if (shown.length) callback(shown, observer);
          }, options);
        }
      };

    // Rotating headlines and recycled list rows are gone by the time the page
    // is read, so their text is noted as it appears.
    const seen = new Set<string>();
    Reflect.set(window, key, seen);
    const note = (node: Node) => {
      if (seen.size >= 20_000) return;
      const element =
        node.nodeType === Node.ELEMENT_NODE
          ? (node as Element)
          : node.parentElement;
      if (element?.closest("script,style,noscript,title")) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent?.replace(/\s+/g, " ").trim();
        if (text) seen.add(text.slice(0, 5_000));
      } else node.childNodes.forEach(note);
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "characterData") note(record.target);
        else record.addedNodes.forEach(note);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }, recordedText);
}

/**
 * Scrolls through the whole page, including inner scrolling panels, then returns
 * to the top and shows anything still left invisible below the first screen.
 */
export async function revealPage(
  page: Page,
  { budget = 30_000, pause = 250 } = {},
) {
  const end = Date.now() + budget;
  let still = 0;
  let height = 0;
  for (let step = 0; step < 250 && Date.now() < end && still < 3; step++) {
    const state = await page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      const before = window.scrollY;
      window.scrollBy({
        top: window.innerHeight * 0.6,
        behavior: "instant",
      });
      return {
        moved: window.scrollY !== before,
        height: root.scrollHeight,
      };
    });
    // Sites with their own scrolling only answer to the wheel.
    if (!state.moved)
      await page.mouse.wheel(0, (page.viewportSize()?.height ?? 900) * 0.6);
    await page.waitForTimeout(pause);
    still = !state.moved && state.height === height ? still + 1 : 0;
    height = state.height;
  }

  await page.evaluate(async (deadline) => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const panels = Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((element) => {
        const style = getComputedStyle(element);
        return (
          (element.scrollHeight > element.clientHeight + 100 &&
            /auto|scroll/.test(style.overflowY)) ||
          (element.scrollWidth > element.clientWidth + 100 &&
            /auto|scroll/.test(style.overflowX))
        );
      })
      .slice(0, 30);
    for (const panel of panels) {
      for (let step = 0; step < 60 && Date.now() < deadline; step++) {
        const before = panel.scrollTop + panel.scrollLeft;
        panel.scrollBy({
          top: panel.clientHeight * 0.8,
          left: panel.clientWidth * 0.8,
          behavior: "instant",
        });
        await wait(80);
        if (panel.scrollTop + panel.scrollLeft === before) break;
      }
      panel.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, end + 10_000);
  await page.mouse.wheel(0, -100_000);
  await page.waitForTimeout(600);

  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {
        // Endless animations cannot be finished.
      }
    }
    // Menus, popups and tooltips are meant to be closed.
    const closed =
      "dialog,nav,[role=dialog],[role=menu],[role=tooltip],[role=listbox],[aria-hidden=true],[popover]";
    const marked =
      "[data-aos],[data-scroll],[data-animate],[data-reveal],[data-sal],[data-framer-appear-id],.wow,.reveal";
    for (const element of document.querySelectorAll<HTMLElement>("body *")) {
      const style = getComputedStyle(element);
      const hidden =
        Number(style.opacity) < 0.05 || element.style.visibility === "hidden";
      const clipped = /inset\([^)]*100%/.test(style.clipPath);
      if (!hidden && !clipped) continue;
      if (element.closest(closed)) continue;
      // Only what an animation would have shown: not a hover layer.
      const animated =
        element.matches(marked) ||
        element.style.opacity !== "" ||
        element.style.visibility !== "" ||
        style.transform !== "none" ||
        clipped;
      if (!animated) continue;
      if (element.getBoundingClientRect().top < window.innerHeight) continue;
      for (const [name, value] of [
        ["animation", "none"],
        ["opacity", "1"],
        ["visibility", "visible"],
        ["transform", "none"],
        ["clip-path", "none"],
      ])
        element.style.setProperty(name!, value!, "important");
    }
  });
  await page.waitForTimeout(600);
}

/**
 * Opens what needs a click: disclosures, tabs and "load more" buttons. Only
 * GET requests can leave the page, so a click cannot change anything remotely.
 */
export async function expandPage(page: Page, budget = 15_000) {
  await page.evaluate(async (limit) => {
    const end = Date.now() + limit;
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    for (const details of document.querySelectorAll("details"))
      details.open = true;
    const more =
      /^(load|show|view|read|see)\s+(more|all)\b|^(more|expand( all)?)$/i;
    const safe = (element: Element) =>
      !element.closest("form") &&
      !(
        element instanceof HTMLAnchorElement &&
        !/^(#|javascript:)/i.test(element.getAttribute("href") ?? "#")
      );
    const clicked = new Set<Element>();
    const press = async (element: Element) => {
      clicked.add(element);
      (element as HTMLElement).click?.();
      await wait(150);
    };
    const openers = document.querySelectorAll(
      '[aria-expanded="false"], [role="tab"]',
    );
    for (const element of Array.from(openers).slice(0, 80)) {
      if (Date.now() > end) return;
      if (safe(element)) await press(element);
    }
    // "Load more" is pressed until it goes away or stops adding text.
    for (let round = 0; round < 30 && Date.now() < end; round++) {
      const button = Array.from(
        document.querySelectorAll("button, [role=button], a"),
      ).find(
        (element) =>
          safe(element) &&
          more.test((element.textContent ?? "").trim()) &&
          (element as HTMLElement).checkVisibility(),
      );
      if (!button) return;
      const before = document.body.textContent?.length ?? 0;
      await press(button);
      await wait(600);
      if ((document.body.textContent?.length ?? 0) <= before) return;
    }
  }, budget);
}
