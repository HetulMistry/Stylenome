export interface ThemeTarget {
  element: "html" | "body";
  attribute: string;
  value: string;
}

/** Only simple theme switches. Never execute selectors or scripts from CSS. */
export function themeTargets(css: string) {
  const found = new Map<string, ThemeTarget>();
  for (const block of css
    .slice(0, 3_000_000)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("{")) {
    const selector = block.slice(-4096).split(/[;}]/).pop()!;
    for (const match of selector.matchAll(
      /(?:^|[,\s(])(?:(html|body|:root))?(?:\[(data-(?:theme|bs-theme|color-scheme|color-mode|mode|palette|skin))\s*=\s*["']?([\w-]{1,60})["']?\]|\.(dark|light|(?:theme|mode|color-scheme)-[\w-]{1,54}|[\w-]{1,54}-theme)(?![\w-]))/gi,
    )) {
      const element = match[1]?.toLowerCase() === "body" ? "body" : "html";
      const attribute = match[2] ?? "class";
      const value = (match[3] ?? match[4])!;
      // Utilities such as show-on-dark-theme react to a theme.
      if (/(^|-)(show|hide|hidden|only|on)-/i.test(value)) continue;
      found.set([element, attribute, value].join(" "), {
        element,
        attribute,
        value,
      });
      if (found.size > 12) return [...found.values()];
    }
  }
  return [...found.values()];
}

/** Serialized into Chromium. Read only visual properties, never DOM content or URLs. */
export function themeEvidence(motionOnly: boolean) {
  const styles: Record<string, string> = {};
  const motion: Record<string, string> = {};
  let truncated = false;
  const clean = (value: string) =>
    value
      .replace(/url\([^)]*\)/gi, "[asset]")
      .replace(/[\x00-\x1f]/g, " ")
      .trim()
      .slice(0, 240);
  const root = document.documentElement;
  const nodes = [
    root,
    document.body,
    ...Array.from(
      document.querySelectorAll(
        "h1,h2,p,a,button,input,nav,header,section,article,footer,main,[role=button]",
      ),
    ).slice(0, 120),
  ];
  const seen = new Set<string>();
  const effects = new Set<string>();
  const selector = (node: Element) =>
    node.localName +
    Array.from(node.classList)
      .filter((n) => /^[\w-]{1,36}$/.test(n))
      .slice(0, 2)
      .map((n) => "." + n)
      .join("");
  let count = 0;
  for (const node of new Set([
    ...nodes,
    ...Array.from(document.querySelectorAll("body *")).slice(0, 1500),
  ])) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const label =
      node === root ? "html" : node === document.body ? "body" : selector(node);
    const effect = (type: string, value: string) => {
      const id = label + type + value;
      if (effects.has(id)) return;
      if (effects.size >= 24) {
        truncated = true;
        return;
      }
      effects.add(id);
      motion[label + " · " + type] = clean(value);
    };
    if (style.transitionDuration.split(",").some((t) => parseFloat(t) > 0))
      effect("transition", style.transition);
    if (style.animationName !== "none") effect("animation", style.animation);
    if (motionOnly || seen.has(label)) continue;
    if (seen.size >= 18) {
      truncated = true;
      continue;
    }
    seen.add(label);
    if (node === root || node === document.body) {
      let variables = 0;
      for (const prop of Array.from(style)) {
        if (!/^--[\w-]{1,64}$/.test(prop)) continue;
        const value = clean(style.getPropertyValue(prop));
        if (
          !value ||
          value.includes("[asset]") ||
          !/(?:^#|^(?:rgb|hsl|oklch|lab|color|calc|clamp|cubic-bezier|linear|steps|var|[\w-]+-gradient)\(|\d(?:px|rem|em|ms|s|%|deg)\b|^ease|^linear$)/i.test(
            value,
          )
        )
          continue;
        if (node !== root && styles["html · " + prop] === value) continue;
        if (++variables > 64) {
          truncated = true;
          break;
        }
        styles[label + " · " + prop] = value;
      }
    }
    for (const prop of [
      "color",
      "background-color",
      "background-image",
      "font-family",
      "font-size",
      "font-weight",
      "line-height",
      "letter-spacing",
      "padding",
      "gap",
      "border",
      "border-radius",
      "box-shadow",
      "backdrop-filter",
      "filter",
      "opacity",
      "color-scheme",
    ]) {
      const value = style.getPropertyValue(prop);
      if (
        !value ||
        ["none", "normal", "0px", "1", "rgba(0, 0, 0, 0)"].includes(value) ||
        value.startsWith("0px none") ||
        value.includes("url(")
      )
        continue;
      if (
        node !== root &&
        [
          "color",
          "font-family",
          "font-size",
          "font-weight",
          "line-height",
          "letter-spacing",
          "color-scheme",
        ].includes(prop) &&
        value === getComputedStyle(node.parentElement!).getPropertyValue(prop)
      )
        continue;
      if (++count > 90) {
        truncated = true;
        break;
      }
      styles[label + " · " + prop] = clean(value);
    }
  }
  for (const animation of document.getAnimations().slice(0, 16)) {
    if (animation instanceof CSSTransition) continue;
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect) || !effect.target) continue;
    const name =
      animation instanceof CSSAnimation
        ? animation.animationName
        : "Web Animation";
    const timing = effect.getTiming();
    const frames = effect
      .getKeyframes()
      .slice(0, 8)
      .map(
        ({ computedOffset, easing, ...props }) =>
          Math.round(computedOffset * 100) +
          "% " +
          Object.entries(props)
            .filter(([key]) => key !== "offset" && key !== "composite")
            .map(([key, value]) => key + " " + String(value))
            .join(", ") +
          (easing === "linear" ? "" : " " + easing),
      );
    const key = selector(effect.target) + " · " + name + " frames";
    motion[key] = clean(
      String(timing.duration) +
        "ms " +
        timing.easing +
        " · " +
        frames.join(" / "),
    );
  }
  return { styles, motion, truncated };
}
