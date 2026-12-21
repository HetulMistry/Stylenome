/**
 * Runs inside the scanned page. Playwright serialises the function, so it must
 * not reference anything outside its own body.
 */
export function collectPage(options: number | { limit: number }) {
  const limit = typeof options === "number" ? options : options.limit;
  type Rule = { state: string; selector: string; declarations: string };
  const candidates: { target: string; rule: Rule }[] = [];
  let budget = 5000;
  function walk(list: CSSRuleList, depth = 0) {
    if (depth > 8) return;
    for (const rule of list) {
      if (--budget < 0 || candidates.length >= 200) return;
      if (
        rule instanceof CSSMediaRule &&
        !matchMedia(rule.conditionText).matches
      )
        continue;
      if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText))
        continue;
      if (rule instanceof CSSGroupingRule) {
        walk(rule.cssRules, depth + 1);
        continue;
      }
      if (!(rule instanceof CSSStyleRule) || rule.selectorText.length > 500)
        continue;
      for (const selector of rule.selectorText.split(/,\s*/)) {
        const match =
          /:(focus-visible|focus|hover|active|disabled|checked)\b/.exec(
            selector,
          );
        if (
          !match ||
          /[\s>+~()]/.test(selector.slice(match.index)) ||
          selector.includes("(")
        )
          continue;
        const target = selector.replace(
          match[0],
          match.index === 0 || /[\s>+~]$/.test(selector.slice(0, match.index))
            ? "*"
            : "",
        );
        candidates.push({
          target,
          rule: {
            state: match[1]!,
            selector,
            declarations: rule.style.cssText.slice(0, 240),
          },
        });
      }
    }
  }
  if (typeof options !== "number")
    for (const sheet of document.styleSheets) {
      try {
        if (
          !sheet.disabled &&
          (!sheet.media.length || matchMedia(sheet.media.mediaText).matches)
        )
          walk(sheet.cssRules);
      } catch {
        /* Opaque sheets remain available in the site-wide CSS report. */
      }
    }
  let remaining = 200;
  function matching(element: Element) {
    const states: Rule[] = [];
    for (const { target, rule } of candidates) {
      try {
        if (element.matches(target)) states.push(rule);
      } catch {
        continue;
      }
      if (states.length >= 12) break;
    }
    return states;
  }
  const viewportWidth = window.innerWidth;
  const clean = (value: string | null | undefined, max = 90) =>
    (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const visible = (element: Element) => {
    const box = element.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height > 0 &&
      element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
    );
  };
  const opaque = (color: string) =>
    color !== "transparent" && !/(,\s*0\)|\/\s*0%?\))$/.test(color);
  const backdrop = (element: Element | null): string => {
    for (; element; element = element.parentElement) {
      const color = getComputedStyle(element).backgroundColor;
      if (opaque(color)) return color;
    }
    return "rgb(255, 255, 255)";
  };

  const elements = [];
  const nodes: Element[] = document.body
    ? [document.body, ...document.body.querySelectorAll("*")]
    : [];
  for (const element of nodes) {
    if (elements.length >= limit) break;
    if (!visible(element)) continue;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const tag = element.localName;
    const role = element.getAttribute("role") ?? "";
    const text = Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "")
      .join("")
      .trim();
    const type = (element.getAttribute("type") ?? "").toLowerCase();
    const px = (value: string) => Math.round(parseFloat(value) || 0);
    const border = px(style.borderTopWidth);
    const radius = style.borderTopLeftRadius.includes("%")
      ? 9999
      : px(style.borderTopLeftRadius);
    const filled = opaque(style.backgroundColor);
    const shadow = style.boxShadow === "none" ? "" : style.boxShadow;
    const padX = px(style.paddingLeft);
    const padY = px(style.paddingTop);

    let kind = "";
    if (
      tag === "button" ||
      role === "button" ||
      (tag === "input" && ["submit", "button"].includes(type)) ||
      (tag === "a" && (filled || border > 0) && padX >= 8 && box.height < 80)
    )
      kind = "button";
    else if (["input", "textarea", "select"].includes(tag))
      kind = ["checkbox", "radio"].includes(type) ? "toggle" : "input";
    else if (tag === "nav" || role === "navigation") kind = "navigation";
    else if (tag === "header" && box.top < 200) kind = "header";
    else if (tag === "footer") kind = "footer";
    else if (tag === "table") kind = "table";
    else if (tag === "dialog" || role === "dialog") kind = "dialog";
    else if (tag === "summary") kind = "disclosure";
    else if (role === "tab") kind = "tab";
    else if (
      filled &&
      radius > 0 &&
      box.height < 36 &&
      box.width < 200 &&
      text.length > 0 &&
      text.length < 30
    )
      kind = "badge";
    else if (
      (shadow || border > 0 || (filled && radius > 0)) &&
      padX >= 12 &&
      box.width >= 180 &&
      box.width < viewportWidth * 0.8 &&
      box.height >= 100 &&
      element.querySelector("h2,h3,h4,p")
    )
      kind = "card";

    let columns = 0;
    if (
      style.display.includes("grid") &&
      style.gridTemplateColumns !== "none"
    ) {
      columns = style.gridTemplateColumns
        .split(" ")
        .filter((value) => value.endsWith("px")).length;
    } else if (
      style.display.includes("flex") &&
      style.flexDirection === "row" &&
      box.width > viewportWidth * 0.6
    ) {
      const rects = Array.from(element.children, (child) =>
        child.getBoundingClientRect(),
      );
      columns = rects.filter(
        (rect) =>
          rect.width > viewportWidth * 0.15 &&
          Math.abs(rect.top - rects[0]!.top) < 40,
      ).length;
    }

    elements.push({
      ...(kind && candidates.length && remaining-- > 0
        ? { states: matching(element) }
        : {}),
      tag,
      kind,
      hasText: text.length > 0,
      color: style.color,
      background: filled
        ? style.backgroundColor
        : tag === "body"
          ? backdrop(element)
          : "",
      backdrop: text ? backdrop(element) : "",
      gradient: style.backgroundImage.includes("gradient(")
        ? style.backgroundImage.slice(0, 200)
        : "",
      fontFamily: style.fontFamily.slice(0, 200),
      fontSize: parseFloat(style.fontSize) || 0,
      fontWeight: parseInt(style.fontWeight, 10) || 400,
      lineHeight: parseFloat(style.lineHeight) || 0,
      letterSpacing: style.letterSpacing,
      textTransform: style.textTransform,
      padding: [
        padY,
        px(style.paddingRight),
        px(style.paddingBottom),
        padX,
      ] as number[],
      margin: [px(style.marginTop), px(style.marginBottom)],
      gap: /flex|grid/.test(style.display) ? px(style.rowGap) : 0,
      radius,
      border,
      borderColor: border ? style.borderTopColor : "",
      shadow: shadow.slice(0, 200),
      blur: style.backdropFilter.includes("blur"),
      display: style.display,
      position: style.position,
      columns,
      transition:
        parseFloat(style.transitionDuration) > 0
          ? {
              property: style.transitionProperty.slice(0, 120),
              duration: style.transitionDuration.slice(0, 80),
              easing: style.transitionTimingFunction.slice(0, 160),
            }
          : null,
      x: Math.round(box.x),
      width: Math.round(box.width),
      height: Math.round(box.height),
    });
  }

  // Every link in the top band counts, however the header is marked up.
  const navLinks = Array.from(document.querySelectorAll("a[href]")).filter(
    (link) => {
      const box = link.getBoundingClientRect();
      return box.top < 100 && box.left < viewportWidth && visible(link);
    },
  ).length;
  const menuButton = Array.from(
    document.querySelectorAll("button, [role=button]"),
  ).some(
    (button) =>
      visible(button) &&
      /menu|navigation|hamburger/i.test(
        `${button.getAttribute("aria-label")} ${button.className} ${button.textContent?.slice(0, 20)}`,
      ),
  );

  // Find the blocks a reader would call sections, opening up page wrappers.
  const blocks = (parent: Element) =>
    Array.from(parent.children).filter(
      (child) => visible(child) && child.getBoundingClientRect().height > 80,
    );
  const expand = (element: Element, depth: number): Element[] => {
    const children = blocks(element);
    if (depth > 8) return [element];
    if (children.length === 1) return expand(children[0]!, depth + 1);
    const tall =
      element.getBoundingClientRect().height > window.innerHeight * 1.8;
    return children.length && (depth === 0 || tall)
      ? children.flatMap((child) => expand(child, depth + 1))
      : [element];
  };
  const sections = expand(document.querySelector("main") ?? document.body, 0)
    .slice(0, 16)
    .map((section) => {
      const has = (selector: string) => section.querySelector(selector);
      const content = section.textContent ?? "";
      if (section.localName === "header" || section.localName === "nav")
        return "navigation";
      if (section.localName === "footer") return "footer";
      if (has("h1")) return "hero";
      if (has("table")) return "data table";
      if (/[$€£₹]\s?\d+[\s\S]{0,20}(\/|per )(mo|month|year|yr)/i.test(content))
        return "pricing";
      if (has("details, [aria-expanded]") && /faq|question/i.test(content))
        return "frequently asked questions";
      if (has("blockquote")) return "testimonials";
      if (has("form")) return "form";
      if (section.querySelectorAll("h3").length >= 3) return "feature grid";
      if (section.querySelectorAll("article").length >= 2) return "card list";
      if (section.querySelectorAll("img").length >= 5)
        return "logo or image wall";
      if (has("img, video, canvas, svg") && has("h2")) return "text with media";
      if (has("a, button") && content.length < 300) return "call to action";
      return "content block";
    });

  const texts = (selector: string, max: number, length: number) =>
    Array.from(document.querySelectorAll(selector))
      .filter(visible)
      .map((element) => clean((element as HTMLElement).innerText, length))
      .filter(Boolean)
      .slice(0, max);
  const images = Array.from(document.images).filter(visible);
  const rules: string[] = [];
  let cssLength = 0;
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (cssLength > 1_500_000) break;
        rules.push(rule.cssText);
        cssLength += rule.cssText.length;
      }
    } catch {
      // Cross-origin sheets are read from the network instead.
    }
  }

  return {
    title: clean(document.title, 150),
    description: clean(
      document
        .querySelector('meta[name="description"]')
        ?.getAttribute("content"),
      300,
    ),
    width: viewportWidth,
    scrollWidth: document.documentElement.scrollWidth,
    elements,
    navLinks,
    menuButton,
    sections,
    headlines: texts("h1, h2", 12, 90),
    actions: texts(
      "button, [role=button], a[class*=btn], a[class*=button]",
      20,
      40,
    ),
    paragraphs: texts("main p, article p, section p", 20, 300),
    images: images.length,
    imagesMissingAlt: images.filter((image) => !image.hasAttribute("alt"))
      .length,
    landmarks: ["header", "nav", "main", "aside", "footer"].filter((name) =>
      document.querySelector(name),
    ),
    links: [
      ...new Set(
        Array.from(document.querySelectorAll("a[href]"))
          .map((link) => (link as HTMLAnchorElement).href)
          .filter(
            (href) => typeof href === "string" && href.startsWith("http"),
          ),
      ),
    ].slice(0, 5_000),
    css: rules.join("\n"),
  };
}

export type PageCapture = ReturnType<typeof collectPage>;
export type CapturedElement = PageCapture["elements"][number];
