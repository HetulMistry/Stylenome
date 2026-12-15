/**
 * Functions sent to the scanned page. Playwright serialises them, so none may
 * reference anything outside its own body.
 */

export interface RawElement {
  selector: string;
  tag: string;
  text: string;
  width: number;
  height: number;
  style: Record<string, string>;
}
export interface RawRecord {
  source:
    | "css-animation"
    | "css-transition"
    | "web-animation"
    | "script"
    | "state-change";
  name: string | null;
  element: number;
  duration: number;
  delay: number;
  iterations: number | null;
  direction: string;
  easing: string;
  keyframes: {
    offset: number;
    easing?: string;
    style: Record<string, string>;
  }[];
}
export interface RawCapture {
  records: RawRecord[];
  elements: Record<number, RawElement>;
  scrollLinked: number;
}
export interface Recorder {
  /** Returns what moved since the last call. */
  take(): RawCapture;
  /** Remembers how things look before an interaction. */
  snapshot(target: number): void;
  /** Adds what differs from the snapshot and was not already recorded. */
  changes(target: number): RawCapture;
}

/** Installed before the page's own scripts, so early motion is not missed. */
export function installRecorder() {
  if (window.top !== window) return;
  const motion = [
    "opacity",
    "transform",
    "translate",
    "scale",
    "rotate",
    "filter",
    "clip-path",
  ];
  const paint = [
    ...motion,
    "color",
    "background-color",
    "border-color",
    "box-shadow",
    "outline-color",
    "outline-style",
    "outline-width",
    "text-decoration-line",
    "text-decoration-color",
    "letter-spacing",
    "visibility",
    "display",
  ];
  const appearance = [
    "color",
    "background-color",
    "border-radius",
    "border-top-width",
    "border-top-style",
    "border-top-color",
    "box-shadow",
    "font-family",
    "font-size",
    "font-weight",
    "padding",
  ];

  const ids = new WeakMap<Element, number>();
  let elements: Record<number, RawElement> = {};
  let records: RawRecord[] = [];
  let scrollLinked = 0;
  let count = 0;
  const seen = new WeakSet<Animation>();
  const sampled = new Map<
    Element,
    {
      start: number;
      changed: number;
      last: string;
      frames: { time: number; style: Record<string, string> }[];
    }
  >();

  const read = (element: Element, names: string[]) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(
      names.map((name) => [name, style.getPropertyValue(name).slice(0, 300)]),
    );
  };
  const simple = (value: string) => /^[a-zA-Z][\w-]{0,30}$/.test(value);
  const selectorOf = (element: Element) => {
    const parts: string[] = [];
    let at: Element | null = element;
    while (at && at !== document.body && parts.length < 4) {
      if (at.id && simple(at.id)) {
        parts.unshift(`#${at.id}`);
        break;
      }
      let part = at.localName;
      const name = Array.from(at.classList).find(simple);
      if (name) part += `.${name}`;
      const tag = at.localName;
      const siblings = at.parentElement
        ? Array.from(at.parentElement.children).filter(
            (child) => child.localName === tag,
          )
        : [];
      if (siblings.length > 1)
        part += `:nth-of-type(${siblings.indexOf(at) + 1})`;
      parts.unshift(part);
      at = at.parentElement;
    }
    return parts.join(" > ") || element.localName;
  };
  const register = (element: Element) => {
    let id = ids.get(element);
    if (id === undefined) ids.set(element, (id = count++));
    if (!elements[id]) {
      const box = element.getBoundingClientRect();
      elements[id] = {
        selector: selectorOf(element),
        tag: element.localName,
        text: ((element as HTMLElement).innerText ?? "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 40),
        width: Math.round(box.width),
        height: Math.round(box.height),
        style: read(element, appearance),
      };
    }
    return id;
  };
  const kebab = (name: string) =>
    name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

  const readAnimations = () => {
    for (const animation of document.getAnimations()) {
      if (seen.has(animation) || records.length >= 600) continue;
      seen.add(animation);
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect) || !effect.target) continue;
      if (effect.pseudoElement) continue;
      if (animation.timeline !== document.timeline) {
        scrollLinked++;
        continue;
      }
      const timing = effect.getTiming();
      const keyframes = effect.getKeyframes().map((frame) => {
        const style: Record<string, string> = {};
        for (const [name, value] of Object.entries(frame))
          if (
            !["offset", "computedOffset", "easing", "composite"].includes(name)
          )
            style[kebab(name)] = String(value).slice(0, 300);
        return { offset: frame.computedOffset, easing: frame.easing, style };
      });
      const transition = "transitionProperty" in animation;
      const keyframed = "animationName" in animation;
      records.push({
        source: transition
          ? "css-transition"
          : keyframed
            ? "css-animation"
            : "web-animation",
        name: keyframed
          ? String((animation as CSSAnimation).animationName)
          : animation.id || null,
        element: register(effect.target),
        duration: typeof timing.duration === "number" ? timing.duration : 0,
        delay: timing.delay ?? 0,
        iterations:
          timing.iterations === Infinity ? null : (timing.iterations ?? 1),
        direction: timing.direction ?? "normal",
        easing: timing.easing ?? "linear",
        keyframes,
      });
    }
  };

  const finish = (element: Element) => {
    const entry = sampled.get(element)!;
    sampled.delete(element);
    const duration = entry.changed - entry.start;
    if (entry.frames.length < 2 || records.length >= 600) return;
    records.push({
      source: "script",
      name: null,
      element: register(element),
      duration: Math.round(duration),
      delay: 0,
      iterations: 1,
      direction: "normal",
      easing: "linear",
      keyframes: entry.frames.map(({ time, style }) => ({
        offset: duration ? (time - entry.start) / duration : 1,
        style,
      })),
    });
  };

  // Libraries that animate by rewriting inline styles never create an
  // Animation object, so their elements are sampled on every frame.
  const probe = document.createElement("div").style;
  new MutationObserver((mutations) => {
    for (const { target, oldValue } of mutations) {
      const element = target as HTMLElement;
      if (sampled.has(element) || sampled.size >= 80) continue;
      if (!element.isConnected || element.getAnimations().length) continue;
      const style = read(element, motion);
      probe.cssText = oldValue ?? "";
      const before = { ...style };
      for (const name of motion) {
        const old = probe.getPropertyValue(name);
        if (old) before[name] = old;
      }
      const now = performance.now();
      sampled.set(element, {
        start: now - 16,
        changed: now,
        last: JSON.stringify(style),
        frames: [
          { time: now - 16, style: before },
          { time: now, style },
        ],
      });
    }
  }).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ["style"],
    attributeOldValue: true,
  });

  const tick = () => {
    readAnimations();
    const now = performance.now();
    for (const [element, entry] of sampled) {
      const style = read(element, motion);
      const key = JSON.stringify(style);
      if (key !== entry.last) {
        entry.last = key;
        entry.changed = now;
        entry.frames.push({ time: now, style });
      }
      // Still for a while, or running so long that it is a loop.
      if (now - entry.changed > 300 || entry.frames.length >= 240)
        finish(element);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const take = (): RawCapture => {
    readAnimations();
    for (const element of Array.from(sampled.keys())) finish(element);
    const captured = { records, elements, scrollLinked };
    records = [];
    elements = {};
    scrollLinked = 0;
    return captured;
  };

  let before = new Map<Element, Record<string, string>>();
  // A negative target means a click, which can change anything on the page.
  const watched = (target: number) => {
    if (target < 0)
      return Array.from(document.querySelectorAll("body *")).slice(0, 2500);
    const element = document.querySelector(`[data-sn-target="${target}"]`);
    return element
      ? [element, ...Array.from(element.querySelectorAll("*")).slice(0, 25)]
      : [];
  };
  const shown = (style: Record<string, string>) =>
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    Number(style.opacity) > 0.01;
  const recorder: Recorder = {
    take,
    snapshot(target) {
      before = new Map(
        watched(target).map((element) => [element, read(element, paint)]),
      );
    },
    changes(target) {
      const captured = take();
      const recorded = new Set(captured.records.map((r) => r.element));
      const wide = target < 0;
      const changed: Element[] = [];
      for (const element of watched(target)) {
        if (changed.length >= 12) break;
        let from = before.get(element);
        const to = read(element, paint);
        // Something a click added to the page fades in from nothing.
        if (!from) {
          if (!wide || !shown(to)) continue;
          from = { ...to, opacity: "0", visibility: "hidden" };
        }
        // A panel that opens changes all its children. Keep only the panel.
        if (wide && changed.some((parent) => parent.contains(element)))
          continue;
        const names = paint.filter((name) => from![name] !== to[name]);
        if (!names.length || (!shown(from) && !shown(to))) continue;
        changed.push(element);
        const known = ids.get(element);
        if (known !== undefined && recorded.has(known)) {
          // An entrance animation on its own does not say it was hidden.
          if (wide && !shown(from) && shown(to))
            for (const record of captured.records) {
              if (record.element !== known) continue;
              record.keyframes[0]!.style.visibility = "hidden";
              record.keyframes.at(-1)!.style.visibility = "visible";
            }
          continue;
        }
        const id = register(element);
        captured.records.push({
          source: "state-change",
          name: null,
          element: id,
          duration: 0,
          delay: 0,
          iterations: 1,
          direction: "normal",
          easing: "linear",
          keyframes: [from, to].map((style, offset) => ({
            offset,
            style: Object.fromEntries(names.map((n) => [n, style[n]!])),
          })),
        });
      }
      Object.assign(captured.elements, elements);
      elements = {};
      return captured;
    },
  };
  Reflect.set(window, "__snMotion", recorder);
}

export interface Target {
  index: number;
  label: string;
  hover: boolean;
  click: boolean;
}

/** Marks the elements worth hovering, focusing and pressing. */
export function findTargets(limit: { hover: number; click: number }): Target[] {
  const found = new Set<Element>(
    document.querySelectorAll(
      "button, [role=button], [role=tab], summary, [aria-expanded], a[href], input, select, textarea",
    ),
  );
  const collect = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        for (const part of rule.selectorText.split(",")) {
          const at = part.indexOf(":hover");
          if (at < 0) continue;
          try {
            Array.from(document.querySelectorAll(part.slice(0, at).trim()))
              .slice(0, 5)
              .forEach((element) => found.add(element));
          } catch {
            // Not a selector on its own, such as "a >".
          }
        }
      } else if ("cssRules" in rule) collect(rule.cssRules as CSSRuleList);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      collect(sheet.cssRules);
    } catch {
      // Cross-origin sheets cannot be read. Controls are still tried.
    }
  }

  // Forms and links are left alone. Only GET requests can leave the page.
  const pressable = (element: Element) =>
    element.matches(
      "button, [role=button], [role=tab], summary, [aria-expanded]",
    ) &&
    !element.closest("form") &&
    !(
      element instanceof HTMLAnchorElement &&
      !/^(#|javascript:)/i.test(element.getAttribute("href") ?? "#")
    );

  const signatures = new Set<string>();
  const targets: Target[] = [];
  let hovers = 0;
  let clicks = 0;
  for (const element of found) {
    if (hovers >= limit.hover && clicks >= limit.click) break;
    if (!element.checkVisibility({ visibilityProperty: true })) continue;
    // Forty identical links only need trying once.
    const signature = `${element.localName}|${element.getAttribute("class")}|${element.getAttribute("aria-controls")}`;
    if (signatures.has(signature)) continue;
    signatures.add(signature);
    const click = pressable(element) && clicks < limit.click;
    const hover = hovers < limit.hover;
    if (!click && !hover) continue;
    if (click) clicks++;
    if (hover) hovers++;
    element.setAttribute("data-sn-target", String(targets.length));
    targets.push({
      index: targets.length,
      label: (
        element.getAttribute("aria-label") ||
        (element as HTMLElement).innerText ||
        element.localName
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 40),
      hover,
      click,
    });
  }
  return targets;
}

/** Names the animation libraries a page has loaded. */
export function findLibraries() {
  const has = (selector: string) => !!document.querySelector(selector);
  return (
    [
      ["GSAP", "gsap" in window],
      ["GSAP ScrollTrigger", "ScrollTrigger" in window],
      ["Framer Motion", has("[data-framer-appear-id]")],
      ["Lottie", "lottie" in window || has("lottie-player")],
      ["AOS", has("[data-aos]")],
      ["Lenis smooth scroll", has("html.lenis")],
      ["Swiper", has(".swiper")],
      ["canvas or WebGL drawing", has("canvas")],
    ] as const
  )
    .filter(([, present]) => present)
    .map(([name]) => name);
}
