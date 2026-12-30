import { composite, parseColor, tidyColors } from "@stylenome/intelligence";

/**
 * Runs inside the scanned page. Playwright serialises the function, so it must
 * not reference anything outside its own body.
 */
export function collectPage(options: number | { limit: number }) {
  const limit = typeof options === "number" ? options : options.limit;
  const viewportWidth = window.innerWidth;
  const clean = (value: string | null | undefined, max = 90) =>
    (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  /** Splits a CSS list, leaving commas inside brackets alone. */
  const splitList = (value: string, separator = ",") => {
    const parts: string[] = [];
    let depth = 0;
    let quote = "";
    let from = 0;
    for (let i = 0; i < value.length; i++) {
      const char = value[i]!;
      if (char === "\\") i++;
      else if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === "(" || char === "[") depth++;
      else if (char === ")" || char === "]") depth--;
      else if (char === separator && !depth) {
        parts.push(value.slice(from, i));
        from = i + 1;
      }
    }
    parts.push(value.slice(from));
    return parts.map((part) => part.trim()).filter(Boolean);
  };

  // Consent banners and development overlays are not the site's own design.
  const foreign =
    '#onetrust-consent-sdk,#CybotCookiebotDialog,#usercentrics-root,#didomi-host,#truste-consent-track,#cookiescript_injected,#termly-code-snippet-support,#hs-eu-cookie-confirmation,.osano-cm-window,.cky-consent-container,.cc-window,.qc-cmp2-container,[id^="fides"],[class^="fides"],[id^="sp_message_container"],nextjs-portal,vercel-live-feedback,vite-error-overlay,astro-dev-toolbar';

  type Rule = { state: string; selector: string; declarations: string };
  const candidates: { target: string; state: string; rule: CSSRule }[] = [];
  const stated =
    /(?<!\\):(focus-visible|focus|hover|active|disabled|checked)(?![\w-])/g;
  /** The selector of the element at rest, when a state on it changes its look. */
  const atRest = (selector: string) => {
    let depth = 0;
    let last = 0;
    let flat = "";
    for (let i = 0; i < selector.length; i++) {
      const char = selector[i]!;
      if (char === "\\") {
        flat += "__";
        i++;
        continue;
      }
      if (char === "(" || char === "[") depth++;
      flat += depth ? "_" : char;
      if (char === ")" || char === "]") depth--;
      else if (!depth && /[\s>+~]/.test(char)) last = i + 1;
    }
    const states = [...flat.matchAll(stated)];
    if (
      new Set(states.map(([, name]) => name)).size !== 1 ||
      states[0]!.index < last ||
      /::|:(before|after)\b/.test(flat.slice(last))
    )
      return null;
    let target = selector;
    for (const { index, 0: text } of states.reverse())
      target = target.slice(0, index) + target.slice(index + text.length);
    return {
      state: states[0]![1]!,
      target: target.length > last ? target : target + "*",
    };
  };
  let budget = 40_000;
  function walk(list: CSSRuleList, parent = "", depth = 0) {
    if (depth > 12) return;
    for (const rule of list) {
      if (--budget < 0 || candidates.length >= 3000) return;
      if (rule instanceof CSSImportRule) {
        try {
          if (rule.styleSheet && matchMedia(rule.media.mediaText).matches)
            walk(rule.styleSheet.cssRules, "", depth + 1);
        } catch {
          /* Opaque, like a cross-origin sheet. */
        }
        continue;
      }
      if (
        rule instanceof CSSMediaRule &&
        !matchMedia(rule.conditionText).matches
      )
        continue;
      if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText))
        continue;
      if (rule instanceof CSSGroupingRule) {
        walk(rule.cssRules, parent, depth + 1);
        continue;
      }
      const own = rule instanceof CSSStyleRule ? rule.selectorText : "";
      // Declarations nested in a media query belong to the rule around it.
      const nested = !own && "style" in rule && parent;
      if ((!own && !nested) || own.length > 2000) continue;
      const scope = splitList(parent).length > 1 ? `:is(${parent})` : parent;
      const selector = nested
        ? parent
        : !parent
          ? own
          : splitList(own)
              .map((part) =>
                part.includes("&")
                  ? part.replaceAll("&", scope)
                  : `${scope} ${part}`,
              )
              .join(", ");
      if ((rule as CSSStyleRule).style.length && selector.includes(":"))
        for (const part of splitList(selector)) {
          const found = atRest(part);
          if (found) candidates.push({ ...found, rule });
        }
      if (rule instanceof CSSStyleRule && rule.cssRules.length)
        walk(rule.cssRules, selector, depth + 1);
    }
  }
  if (typeof options !== "number")
    for (const sheet of [
      ...document.styleSheets,
      ...document.adoptedStyleSheets,
    ]) {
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

  /** Replaces var() by what it means here. Null when it means nothing. */
  const resolveVars = (
    value: string,
    lookup: (name: string) => string,
  ): string | null => {
    for (let round = 0; round < 24; round++) {
      const at = value.lastIndexOf("var(");
      if (at < 0) return value.trim();
      const end = value.indexOf(")", at);
      // The innermost var() may still hold brackets, as in var(--x, rgb(0 0 0)).
      let close = end;
      for (
        let open = value.slice(at + 4, close).split("(").length - 1;
        open > 0 && close > 0;
        open--
      )
        close = value.indexOf(")", close + 1);
      if (close < 0) return null;
      const [name = "", ...rest] = splitList(value.slice(at + 4, close));
      const known = lookup(name).trim() || rest.join(", ");
      if (!known && !/,\s*$/.test(value.slice(at + 4, close))) return null;
      value = value.slice(0, at) + known + value.slice(close + 1);
      if (value.length > 4000) return null;
    }
    return null;
  };
  let remaining = 200;
  /** What each state changes on the element, later rules winning. */
  function matching(element: Element): Rule[] {
    const states = new Map<
      string,
      { selectors: Set<string>; declarations: Map<string, string> }
    >();
    const computed = getComputedStyle(element);
    for (const { target, state, rule } of candidates) {
      try {
        if (!element.matches(target)) continue;
      } catch {
        continue;
      }
      const { style } = rule as CSSStyleRule;
      const entry = states.get(state) ?? {
        selectors: new Set<string>(),
        declarations: new Map<string, string>(),
      };
      let changed = false;
      for (const declaration of splitList(style.cssText, ";")) {
        const colon = declaration.indexOf(":");
        const name = declaration.slice(0, colon).trim();
        if (name.startsWith("--tw-")) continue;
        const value = resolveVars(
          declaration.slice(colon + 1).replace(/\s*!important\s*$/, ""),
          (variable) =>
            style.getPropertyValue(variable) ||
            computed.getPropertyValue(variable),
        );
        if (!value || value.length > 600 || /url\(/i.test(value)) continue;
        entry.declarations.delete(name);
        entry.declarations.set(name, value);
        changed = true;
      }
      if (!changed) continue;
      entry.selectors.add(
        rule instanceof CSSStyleRule && !rule.selectorText.includes("&")
          ? clean(rule.selectorText, 100)
          : clean(`${target}:${state}`, 100),
      );
      states.set(state, entry);
    }
    return [...states].map(([state, { selectors, declarations }]) => ({
      state,
      selector: [...selectors].slice(0, 3).join(", "),
      declarations: [...declarations]
        .slice(-12)
        .map(([name, value]) => `${name}: ${value}`)
        .join("; "),
    }));
  }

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
  /** Visible, on the page, and part of the site rather than a widget on it. */
  const shown = (element: Element) => {
    if (!visible(element) || element.closest(foreign)) return false;
    const box = element.getBoundingClientRect();
    if (box.right <= 0 || box.bottom + window.scrollY <= 0) return false;
    if (box.width > 2 && box.height > 2) return true;
    // A thin line can be a divider. Thin text is for screen readers only.
    return !element.textContent?.trim();
  };
  const alpha = (color: string) => {
    if (color === "transparent") return 0;
    const found =
      /\/\s*([\d.e-]+|none)\)$/.exec(color)?.[1] ??
      /^rgba\((?:[^,]+,){3}\s*([\d.e-]+)\)$/.exec(color)?.[1];
    return found === undefined ? 1 : parseFloat(found) || 0;
  };

  const nodes: Element[] = [];
  const gather = (root: ParentNode) => {
    for (const element of root.querySelectorAll("*")) {
      if (nodes.length >= 40_000) return;
      if ((element as SVGElement).ownerSVGElement) continue;
      nodes.push(element);
      if (element.shadowRoot) gather(element.shadowRoot);
    }
  };
  if (document.body) {
    nodes.push(document.body);
    gather(document.body);
  }

  const scheme = getComputedStyle(document.documentElement).colorScheme;
  let canvas =
    scheme.includes("dark") &&
    (!scheme.includes("light") ||
      matchMedia("(prefers-color-scheme: dark)").matches)
      ? "rgb(18, 18, 18)"
      : "rgb(255, 255, 255)";
  const painted = [document.documentElement, document.body].some(
    (element) =>
      element && alpha(getComputedStyle(element).backgroundColor) === 1,
  );
  // Some sites paint the page with a full-size layer behind the content.
  if (!painted)
    for (const element of nodes) {
      const style = getComputedStyle(element);
      if (
        !/fixed|absolute/.test(style.position) ||
        !(parseInt(style.zIndex, 10) < 0) ||
        alpha(style.backgroundColor) < 1
      )
        continue;
      const box = element.getBoundingClientRect();
      if (
        box.width >= viewportWidth * 0.95 &&
        box.height >= window.innerHeight * 0.95 &&
        visible(element)
      ) {
        canvas = style.backgroundColor;
        break;
      }
    }

  type Under = { layers: string[]; image: boolean };
  const unders = new Map<Element, Under>();
  /** The colors painted under an element's content, nearest first. */
  const under = (element: Element | null): Under => {
    if (!element) return { layers: [canvas], image: false };
    const known = unders.get(element);
    if (known) return known;
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    const opacity = alpha(backgroundColor);
    const root = element.getRootNode();
    const below: Under =
      opacity === 1
        ? { layers: [], image: false }
        : under(
            element.parentElement ??
              (root instanceof ShadowRoot ? root.host : null),
          );
    const result = {
      layers: opacity ? [backgroundColor, ...below.layers] : below.layers,
      image: below.image || backgroundImage !== "none",
    };
    unders.set(element, result);
    return result;
  };

  // A long page is sampled evenly, keeping room for what defines a design.
  const spread = <T>(items: T[], max: number) =>
    items.length <= max
      ? items
      : Array.from(
          { length: max },
          (_, i) => items[Math.floor((i * items.length) / max)]!,
        );
  const present = nodes.filter(
    (element) => element === document.body || shown(element),
  );
  let sampled = present;
  if (present.length > limit) {
    const telling = present.filter((element) =>
      element.matches(
        "body,header,nav,main,footer,h1,h2,h3,button,input,textarea,select,table,dialog,[role=button],[role=tab]",
      ),
    );
    const kept = new Set(spread(telling, Math.ceil(limit / 2)));
    for (const element of spread(
      present.filter((element) => !kept.has(element)),
      limit - kept.size,
    ))
      kept.add(element);
    sampled = present.filter((element) => kept.has(element));
  }

  /** Enough to find an element again: its tag, ID and first classes. */
  const describe = (element: Element) => {
    const plain = (name: string) => /^[a-z_][\w-]{0,40}$/i.test(name);
    const id = plain(element.id) ? `#${element.id}` : "";
    const classes = Array.from(element.classList)
      .filter(plain)
      .slice(0, id ? 0 : 2);
    return [element.localName + id, ...classes].join(".");
  };

  const px = (value: string) => {
    const size = parseFloat(value) || 0;
    // A hairline is still a line.
    return size > 0 && size < 1 ? 1 : Math.round(size);
  };
  const elements = [];
  for (const element of sampled) {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const tag = element.localName;
    const role = element.getAttribute("role") ?? "";
    const type = (element.getAttribute("type") ?? "").toLowerCase();
    const isButtonInput =
      tag === "input" && ["submit", "button", "reset"].includes(type);
    const text = isButtonInput
      ? (element as HTMLInputElement).value.trim()
      : Array.from(element.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? "")
          .join("")
          .replace(/\s+/g, " ")
          .trim();
    const sides = [
      ["top", px(style.borderTopWidth), style.borderTopColor],
      ["right", px(style.borderRightWidth), style.borderRightColor],
      ["bottom", px(style.borderBottomWidth), style.borderBottomColor],
      ["left", px(style.borderLeftWidth), style.borderLeftColor],
    ] as const;
    const drawn = sides.filter(([, width, color]) => width && alpha(color));
    const [side = "", border = 0, borderColor = ""] = drawn[0] ?? [];
    const corner = parseFloat(style.borderTopLeftRadius) || 0;
    const rounded =
      style.borderTopLeftRadius.includes("%") && corner >= 50
        ? 9999
        : style.borderTopLeftRadius.includes("%")
          ? Math.round((corner / 100) * box.height)
          : px(style.borderTopLeftRadius);
    // A radius of half the height looks the same as any larger one.
    const radius =
      rounded && box.height >= 12 && rounded * 2 >= box.height - 1
        ? 9999
        : rounded;
    const gradient = splitList(style.backgroundImage)
      .filter((layer) => /^[\w-]*gradient\(/.test(layer))
      .join(", ");
    const filled = alpha(style.backgroundColor) > 0.02;
    const surface = filled || gradient !== "";
    const shadow = style.boxShadow === "none" ? "" : style.boxShadow;
    const padX = px(style.paddingLeft);
    const padY = px(style.paddingTop);

    let kind = "";
    if (role === "tab") kind = "tab";
    else if (role === "switch" || ["checkbox", "radio"].includes(type))
      kind = "toggle";
    else if (
      // A clickable card or overlay behaves like a button without being one.
      ((tag === "button" || role === "button" || isButtonInput) &&
        box.height < 120) ||
      (tag === "a" &&
        (surface || border > 0) &&
        padX >= 8 &&
        box.height >= 24 &&
        box.height < 80)
    )
      kind = "button";
    else if (["input", "textarea", "select"].includes(tag)) kind = "input";
    else if (tag === "nav" || role === "navigation") kind = "navigation";
    else if (
      (tag === "header" || role === "banner") &&
      box.top + window.scrollY < 200 &&
      box.width >= viewportWidth * 0.5
    )
      kind = "header";
    else if (tag === "footer") kind = "footer";
    else if (tag === "table") kind = "table";
    else if (tag === "dialog" || role === "dialog") kind = "dialog";
    else if (tag === "summary") kind = "disclosure";
    else if (
      (filled || drawn.length === 4) &&
      radius > 0 &&
      box.height < 36 &&
      box.width < 200 &&
      text.length > 0 &&
      text.length < 30 &&
      !element.closest("pre,code,kbd,samp,td,button")
    )
      kind = "badge";
    else if (
      (shadow || border > 0 || (surface && radius > 0)) &&
      padX >= 12 &&
      box.width >= 180 &&
      box.width < viewportWidth * (viewportWidth < 600 ? 0.98 : 0.8) &&
      box.height >= 100 &&
      element.querySelector("h2,h3,h4,p")
    )
      kind = "card";

    const isGrid = style.display.includes("grid");
    const isFlex = style.display.includes("flex");
    let columns = 0;
    let gap = 0;
    if (isGrid || isFlex) {
      const rects = Array.from(element.children)
        .filter(visible)
        .map((child) => child.getBoundingClientRect());
      const row = rects.filter(
        (rect) =>
          Math.abs(rect.top - rects[0]!.top) < 40 &&
          rect.width >= Math.max(100, box.width * 0.06),
      );
      const inRows = isGrid
        ? row.length > 1
        : style.flexDirection.startsWith("row");
      if (rects.length > 1) gap = px(inRows ? style.columnGap : style.rowGap);
      if (
        inRows &&
        box.width >= viewportWidth * 0.5 &&
        (isGrid || row.every((rect) => rect.width > viewportWidth * 0.15))
      )
        columns = new Set(row.map((rect) => Math.round(rect.left))).size;
    }
    const chrome =
      element.closest(
        "nav,footer,[role=navigation],[role=banner],[role=contentinfo]",
      ) !== null ||
      element.closest("header")?.closest("main,article,section") === null;
    const { layers, image } = under(element);
    // The label of a control often sits in elements inside it.
    const labels =
      /^(button|tab)$/.test(kind) && !text
        ? Array.from(element.querySelectorAll("*")).filter(
            (child) =>
              !(child as SVGElement).ownerSVGElement &&
              Array.from(child.childNodes).some(
                (node) =>
                  node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
              ) &&
              shown(child),
          )
        : [];
    // A label on a fill of its own says nothing about text on the control.
    const label = labels.find(
      (child) => under(child).layers.join() === layers.join(),
    );

    elements.push({
      ...(kind && candidates.length && remaining-- > 0
        ? { states: matching(element) }
        : {}),
      tag,
      kind,
      hasText: text.length > 0,
      selector: text ? describe(element) : "",
      exempt: element.closest(":disabled,[aria-disabled=true]") !== null,
      // The words of a heading often sit in elements inside it.
      textLength: Math.min(
        /^h[1-6]$/.test(tag)
          ? clean(element.textContent, 2000).length
          : text.length,
        2000,
      ),
      labelled:
        kind === "button" && !text && !element.textContent?.trim()
          ? false
          : true,
      chrome,
      // Letters filled with a gradient hide their `color`, so none is recorded.
      color: label
        ? getComputedStyle(label).webkitTextFillColor
        : labels.length
          ? ""
          : style.webkitTextFillColor,
      background: filled || tag === "body" ? style.backgroundColor : "",
      layers,
      overImage: image,
      gradient: gradient.slice(0, 2000),
      fontFamily: style.fontFamily.slice(0, 300),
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
      gap,
      radius,
      border,
      /** Empty when the line goes all the way round. */
      borderSide: drawn.length === 4 ? "" : side,
      borderColor,
      shadow: shadow.slice(0, 3000),
      blur: style.backdropFilter.includes("blur"),
      display: style.display,
      position: style.position,
      columns,
      animation: style.animationName === "none" ? "" : style.animationName,
      transition:
        /[1-9]/.test(style.transitionDuration) &&
        style.transitionProperty !== "none"
          ? {
              property: style.transitionProperty.slice(0, 200),
              duration: style.transitionDuration.slice(0, 200),
              easing: style.transitionTimingFunction.slice(0, 400),
            }
          : null,
      x: Math.round(box.x),
      width: Math.round(box.width),
      height: Math.round(box.height),
    });
  }

  const blockKind = (element: Element) => {
    const tag = element.localName;
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (/^(p|ul|ol|dl|blockquote|pre)$/.test(tag)) return "text";
    if (/^(a|button)$/.test(tag)) return "action";
    if (tag === "label" || tag === "small") return "label";
    if (/^(img|picture|video|svg|canvas|figure|iframe)$/.test(tag))
      return "media";
    if (/^(section|header|footer|main)$/.test(tag)) return "section";
    // Wrappers count as what they wrap when that is a single thing.
    if (element.children.length === 1 && !element.textContent?.trim())
      return "media";
    return element.querySelector("a,button") &&
      !element.querySelector("h1,h2,h3,h4,h5,h6,p,ul,ol,img,form")
      ? "action"
      : "group";
  };
  /** How blocks relate on a wide screen: grids, stacked neighbors, left edges. */
  const relate = () => {
    const grids = [];
    const pairs = [];
    const lefts = new Map<number, number>();
    for (const element of sampled) {
      if (element.closest("nav,footer,svg,table")) continue;
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (
        blockKind(element) !== "group" &&
        blockKind(element) !== "section" &&
        box.width >= 40 &&
        !/inline/.test(style.display)
      )
        lefts.set(Math.round(box.x), (lefts.get(Math.round(box.x)) ?? 0) + 1);
      const children = Array.from(element.children)
        .filter(
          (child) =>
            visible(child) &&
            !/absolute|fixed/.test(getComputedStyle(child).position),
        )
        .slice(0, 60)
        .map((child) => ({ child, box: child.getBoundingClientRect() }));
      if (children.length < 2) continue;
      if (/grid|flex/.test(style.display) && box.width >= viewportWidth * 0.3) {
        const row = children.filter(
          (entry) =>
            Math.abs(entry.box.top - children[0]!.box.top) < 4 &&
            entry.box.width >= 100,
        );
        if (row.length > 1 && grids.length < 60) {
          const widths = row.map((entry) => entry.box.width);
          grids.push({
            columns: row.length,
            gap: Math.max(0, px(String(row[1]!.box.left - row[0]!.box.right))),
            rowGap: px(style.rowGap),
            even: Math.max(...widths) - Math.min(...widths) <= 2,
            width: Math.round(box.width),
          });
        }
      }
      for (let i = 1; i < children.length && pairs.length < 400; i++) {
        const above = children[i - 1]!;
        const below = children[i]!;
        const gap = Math.round(below.box.top - above.box.bottom);
        if (gap <= 0 || gap > 400) continue;
        pairs.push({
          from: blockKind(above.child),
          to: blockKind(below.child),
          gap,
        });
      }
    }
    return {
      grids,
      pairs,
      edges: [...lefts]
        .map(([x, count]) => ({ x, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 20),
    };
  };

  const variables: Record<string, string> = {};
  for (const element of [document.documentElement, document.body]) {
    if (!element) continue;
    const style = getComputedStyle(element);
    for (const name of style) {
      if (!name.startsWith("--") || name.startsWith("--tw-")) continue;
      const value = clean(style.getPropertyValue(name), 201);
      if (value && value.length <= 200 && Object.keys(variables).length < 1500)
        variables[name] ??= value;
    }
  }

  // Every link in the top band counts, however the header is marked up.
  const navLinks = Array.from(document.querySelectorAll("a[href]")).filter(
    (link) => {
      const box = link.getBoundingClientRect();
      return box.top < 100 && box.left < viewportWidth && shown(link);
    },
  ).length;
  const menuButton = Array.from(
    document.querySelectorAll("button, [role=button]"),
  ).some(
    (button) =>
      shown(button) &&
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
      .filter((element) => shown(element) && !element.closest("nav,footer"))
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
    layout: viewportWidth >= 1024 ? relate() : null,
    elements,
    variables,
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

export interface FocusAudit {
  /** Controls that Tab reached, and how many of them visibly changed. */
  stops: number;
  visible: number;
  samples: { selector: string; indicator: string }[];
  missing: string[];
}
type RawCapture = ReturnType<typeof collectPage>;
type RawElement = RawCapture["elements"][number];
export type CapturedElement = Omit<
  RawElement,
  "layers" | "selector" | "exempt"
> & {
  selector?: string;
  /** Inactive controls need no contrast. */
  exempt?: boolean;
  /** The opaque color behind the element's text. Empty over a picture. */
  backdrop: string;
};
export type PageCapture = Omit<RawCapture, "elements" | "layout"> & {
  elements: CapturedElement[];
  layout?: RawCapture["layout"];
  /** What pressing Tab showed. Only on pages that were read in detail. */
  focus?: FocusAudit;
};

/** Turns see-through colors into the ones a reader sees. */
export function resolveCapture({
  elements,
  ...capture
}: RawCapture): PageCapture {
  const flatten = (layers: string[]) =>
    layers.reduceRight((under, layer) => {
      const color = parseColor(layer);
      return color ? composite(color, under) : under;
    }, "#ffffff");
  return {
    ...capture,
    elements: elements.map(({ layers, ...element }) => {
      const surface = flatten(layers);
      const over = (value: string) => {
        const color = value ? parseColor(value) : undefined;
        return color?.alpha ? composite(color, surface) : "";
      };
      return {
        ...element,
        color: over(element.color),
        background: element.background ? surface : "",
        borderColor: over(element.borderColor),
        backdrop: element.hasText && !element.overImage ? surface : "",
        shadow: tidyColors(element.shadow),
        gradient: tidyColors(element.gradient),
      };
    }),
  };
}
