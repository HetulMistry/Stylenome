import { accentText, composite } from "@stylenome/intelligence";
import { chroma, contrast } from "./analyze.js";
import { cssTokens } from "./tokens.js";
import { componentCss } from "./render.js";
import type { DnaColor, SiteDna } from "./model.js";

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

const palette = (colors: DnaColor[]) =>
  Object.fromEntries(
    colors
      .filter(({ role }) => role !== "other")
      .map(({ role, hex }) => [role, hex]),
  );
/** Mixes a color toward another until it stands out enough. */
function toward(hex: string, goal: string, against: string, ratio: number) {
  let next = hex;
  for (let alpha = 0.1; alpha < 1 && contrast(next, against) < ratio;)
    next = composite({ hex: goal, alpha: (alpha += 0.1) }, hex);
  return contrast(next, against) < ratio ? goal : next;
}

/** The hex value of a plain color or of a color token. */
const solid = (value = "", roles: Record<string, string>) =>
  /^#[\da-f]{6}$/.test(value)
    ? value
    : roles[/^var\(--color-([\w-]+)\)$/.exec(value)?.[1] ?? ""];
/** Letters painted with a gradient report the hidden color underneath, or none. */
function withVisibleLabels(dna: SiteDna): SiteDna {
  const roles = palette(dna.color.colors);
  const components = dna.components.components.map((group) => ({
    ...group,
    variants: group.variants.map((variant) => {
      const fill = solid(variant.style.background, roles);
      const ink = variant.style.color
        ? solid(variant.style.color, roles)
        : fill;
      return fill && ink && contrast(ink, fill) < 2
        ? { ...variant, style: { ...variant.style, color: accentText(fill) } }
        : variant;
    }),
  }));
  return { ...dna, components: { ...dna.components, components } };
}

/**
 * The theme a design does not open in. Measured dark colors come first. What is
 * missing is worked out by trading the text and background colors.
 */
function otherTheme({ color, components }: SiteDna) {
  const base = palette(color.colors);
  const { background: paper = "#ffffff" } = base;
  const dark = accentText(paper) === "#111111";
  // A dark design has no measured light colors.
  const known = dark && color.dark ? palette(color.dark) : {};
  const [black, white] = dark ? ["#000000", "#ffffff"] : ["#ffffff", "#000000"];
  const ground =
    known.background ??
    toward(base.text ?? accentText(paper), black!, white!, dark ? 15 : 18.5);
  const text = toward(known.text ?? paper, accentText(ground), ground, 7);
  const mix = (alpha: number) => composite({ hex: text, alpha }, ground);
  const accent =
    known.accent ??
    (!base.accent || contrast(base.accent, ground) >= 3
      ? base.accent
      : chroma(base.accent) < 0.15
        ? text
        : toward(base.accent, text, ground, 4.5));
  const colors: Record<string, string> = {
    ...known,
    background: ground,
    text,
    surface:
      known.surface && contrast(known.surface, text) >= 4.5
        ? known.surface
        : mix(0.1),
    muted: known.muted ?? mix(0.7),
    border: known.border ?? mix(0.2),
    ...(accent && {
      accent,
      "accent-text":
        known["accent-text"] ??
        (accent === base.accent &&
        base["accent-text"] &&
        contrast(base["accent-text"], accent) >= 2
          ? base["accent-text"]
          : accentText(accent)),
    }),
  };
  // A recipe can hold a color that only suits the theme it was measured in. All
  // are written again, because a later variant overrides the first.
  const recipes = components.components.flatMap(({ kind, variants }) =>
    variants.flatMap(({ style }, index) => {
      let { background: fill, color: ink } = style;
      const roles = { ...base, ...colors };
      const back = solid(fill, roles);
      const front = solid(ink, roles);
      if (!back && !front) return [];
      if (contrast(front ?? text, back ?? ground) < 4.5) {
        const lead = kind === "button" && accent && fill?.includes("accent");
        if (back) fill = `var(--color-${lead ? "accent" : "surface"})`;
        ink = `var(--color-${back && lead ? "accent-text" : "text"})`;
      }
      return `.${kind}${index ? `--${index + 1}` : ""} { ${fill ? `background: ${fill}; ` : ""}${ink ? `color: ${ink}; ` : ""}}`;
    }),
  );
  return {
    dark,
    measured: Boolean(known.background),
    colors,
    recipes,
  };
}

/** Runs in the preview. It must not use anything outside its own body. */
function behave(options: {
  pointer: boolean;
  scene: boolean;
  spin: boolean;
  other: string;
}) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  // The app around the frame switches the theme here, so the page keeps its place.
  addEventListener("message", ({ data }) => {
    if (data === "light" || data === "dark")
      document.querySelector<HTMLStyleElement>("#other-theme")!.media =
        data === options.other ? "all" : "not all";
  });
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries)
        if (isIntersecting) {
          target.classList.add("in");
          seen.unobserve(target);
        }
    },
    { threshold: 0.15 },
  );
  document.querySelectorAll(".reveal").forEach((node) => seen.observe(node));
  document.querySelectorAll("form").forEach((form) =>
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      form.querySelector("[role=status]")!.textContent =
        "Saved. This form is a sample.";
    }),
  );
  document.querySelectorAll("a").forEach((link) =>
    link.addEventListener("click", (event) => {
      event.preventDefault();
      link.closest(".menu")?.removeAttribute("open");
      document
        .querySelector(link.getAttribute("href")!)
        ?.scrollIntoView({ behavior: still.matches ? "auto" : "smooth" });
    }),
  );
  let x = 0;
  let y = 0;
  addEventListener("pointermove", (event) => {
    x = (event.clientX / innerWidth) * 2 - 1;
    y = (event.clientY / innerHeight) * 2 - 1;
    if (!options.pointer || still.matches) return;
    document.documentElement.style.setProperty("--x", String(x));
    document.documentElement.style.setProperty("--y", String(y));
  });
  const canvas = document.querySelector("canvas");
  const pen = canvas?.getContext("2d");
  if (!canvas || !pen || !options.scene) return;
  // Points on a sphere, spread evenly by the golden angle.
  const points = Array.from({ length: 520 }, (_, i) => {
    const height = 1 - (2 * (i + 0.5)) / 520;
    const around = Math.sqrt(1 - height * height);
    const angle = i * 2.39996;
    return [Math.cos(angle) * around, height, Math.sin(angle) * around];
  });
  let turn = 0;
  let tilt = 0;
  const draw = () => {
    const size = canvas.clientWidth * devicePixelRatio;
    const tall = canvas.clientHeight * devicePixelRatio;
    if (canvas.width !== size || canvas.height !== tall)
      Object.assign(canvas, { width: size, height: tall });
    if (options.spin && !still.matches) turn += 0.003;
    const angle = turn + scrollY / 500 + (options.pointer ? x * 0.4 : 0);
    tilt += ((options.pointer ? y * 0.3 : 0) - tilt) * 0.08;
    pen.clearRect(0, 0, size, tall);
    pen.fillStyle = getComputedStyle(canvas).color;
    const radius = Math.min(size, tall) * 0.4;
    for (const [px, py, pz] of points as [number, number, number][]) {
      const rx = px * Math.cos(angle) + pz * Math.sin(angle);
      const deep = pz * Math.cos(angle) - px * Math.sin(angle);
      const ry = py * Math.cos(tilt) - deep * Math.sin(tilt);
      const rz = deep * Math.cos(tilt) + py * Math.sin(tilt);
      const near = 1 / (1.7 - rz * 0.6);
      pen.globalAlpha = 0.25 + 0.75 * ((rz + 1) / 2);
      pen.beginPath();
      pen.arc(
        size / 2 + rx * radius * near * 1.6,
        tall / 2 + ry * radius * near * 1.6,
        Math.max(1, near * size * 0.004),
        0,
        7,
      );
      pen.fill();
    }
    if (!still.matches) requestAnimationFrame(draw);
  };
  addEventListener("resize", draw);
  if (still.matches)
    for (const type of ["scroll", "message"]) addEventListener(type, draw);
  draw();
}

const items = [
  ["Plan the route", "Mark stops on the map and see how long each leg takes."],
  ["Pack for weather", "A forecast for every stop, updated each morning."],
  ["Share the trip", "Send one link. Friends can add places and notes."],
  ["Keep a journal", "Photos and notes land on the day they were made."],
  ["Track the cost", "Split fuel and tickets without a spreadsheet."],
  ["Work offline", "Maps and bookings stay on the phone."],
] as const;

/**
 * A working page in the design, with copy of our own. It follows the section
 * order, components, states and movement that were measured, so a person can
 * judge the design file before giving it to an agent.
 */
export function renderPreview(
  source: SiteDna,
  { theme }: { theme?: "light" | "dark" | undefined } = {},
) {
  const dna = withVisibleLabels(source);
  const { experience, spacing, typography, shape, motion } = dna;
  const kinds = new Map(
    dna.components.components.map((entry) => [entry.kind, entry] as const),
  );
  const variants = (kind: string) => kinds.get(kind)?.variants.length ?? 0;
  const name = (index: number) =>
    index ? `button button--${index + 1}` : "button";
  /** A filled recipe leads and a quiet one follows. Text links are neither. */
  const buttons = (() => {
    const list = kinds.get("button")?.variants ?? [];
    const filled = ({ style }: (typeof list)[number]) =>
      !/^(transparent|none|rgba\(\d+, \d+, \d+, 0\))?$/.test(
        style.background ?? "",
      ) &&
      parseFloat(style.padding ?? "0") + parseFloat(style.height ?? "0") > 8;
    const accent = list.findIndex(
      (entry) => filled(entry) && entry.style.background?.includes("accent"),
    );
    const first = accent >= 0 ? accent : list.findIndex(filled);
    const second = list.findIndex(
      ({ style }, i) =>
        i !== first &&
        style.background !== list[first]?.style.background &&
        /[1-9]/.test(style.border ?? "") &&
        !/^0/.test(style.border ?? ""),
    );
    return [
      first < 0 ? "button plain" : name(first),
      second < 0 ? "button quiet" : name(second),
    ];
  })() as [string, string];
  const card = variants("card") ? "card" : "card plain";
  const words = (text: string) =>
    escape(
      dna.voice.casing === "title"
        ? text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
        : dna.voice.casing === "lower"
          ? text.toLowerCase()
          : text,
    );
  const casing = dna.voice.casing === "upper" ? "uppercase" : "none";
  const step = (...roles: string[]) =>
    typography.scale.find(({ role }) => roles.includes(role.toLowerCase()));
  const largest = typography.scale.reduce(
    (best, entry) => (entry.size > best.size ? entry : best),
    typography.scale[0] ?? {
      size: 44,
      lineHeight: 1.1,
      weight: 650,
      letterSpacing: "0px",
    },
  );
  const second = step("h2", "title") ?? largest;
  const small = typography.mobileScale.reduce(
    (best, { size }) => Math.max(best, size),
    0,
  );
  const type = (selector: string, from: typeof largest, mobile = 0) => {
    const least = mobile || Math.min(from.size, 34);
    return `${selector} { font-size: clamp(${least}px, ${Math.round((from.size / 14.4) * 100) / 100}vw, ${from.size}px); font-weight: ${from.weight}; line-height: ${from.lineHeight ?? 1.15}; letter-spacing: ${/^-?[\d.]+(px|em)$/.test(from.letterSpacing) ? from.letterSpacing : "normal"}; }`;
  };
  const columns = clamp(
    Math.max(...spacing.columns.filter((count) => count > 1), 3),
    2,
    4,
  );
  const still = dna.provenance !== null && motion.durations[0] === 0;
  const counts = experience?.counts;
  const slow = clamp(experience?.timing?.typical ?? 500, 200, 1200);
  const easing = experience?.easings[0] ?? motion.easings[0] ?? "ease-out";
  const reveals = !still && Boolean(counts?.reveals || counts?.entrances);
  const reveal = reveals ? " reveal" : "";
  const scene = Boolean(experience?.scene);
  const art = `<div class="art">${scene ? `<canvas aria-hidden="true"></canvas>` : `<svg viewBox="0 0 400 260" aria-hidden="true" preserveAspectRatio="xMidYMid slice"><circle cx="292" cy="88" r="46" fill="currentColor"/>${Array.from({ length: 9 }, (_, i) => `<path fill="none" stroke="var(--color-text, #111)" stroke-opacity="${0.12 + i * 0.05}" d="M-10 ${150 + i * 14}Q80 ${84 + i * 18} 190 ${156 + i * 12}T420 ${128 + i * 16}"/>`).join("")}</svg>`}</div>`;
  const actions = `<div class="row"><a class="${buttons[0]}" href="#form">${words("Start a trip")}</a><a class="${buttons[1]}" href="#more">${words("See a sample")}</a></div>`;
  const cards = (list: readonly (readonly [string, string])[]) =>
    `<div class="grid">${list.map(([title, text]) => `<article class="${card} tilt${reveal}"><h3>${words(title)}</h3><p>${escape(text)}</p></article>`).join("")}</div>`;
  const heading = (title: string, text = "") =>
    `<div class="head${reveal}"><h2>${words(title)}</h2>${text ? `<p class="lead">${escape(text)}</p>` : ""}</div>`;

  const sections: Record<string, (index: number) => string> = {
    hero: () =>
      `<div class="split"><div class="${reveals ? "enter" : ""}">${variants("badge") ? `<span class="badge">${words("New this week")}</span>` : ""}<h1>${words("Trips that plan themselves")}</h1><p class="lead">${escape(dna.voice.person === "we" ? "We turn a rough idea into a route, a packing list and a shared calendar." : "Turn a rough idea into a route, a packing list and a shared calendar.")}</p>${actions}</div>${art}</div>`,
    "feature grid": () =>
      heading("Everything in one place") +
      cards(items.slice(0, columns * (columns > 3 ? 1 : 2))),
    "card list": () =>
      heading("Popular this month") + cards(items.slice(0, columns)),
    "text with media": (index) =>
      `<div class="split${index % 2 ? " turned" : ""}">${heading("A map that listens", "Drag a stop and the times change with it. Nothing else to update.")}<div class="panel${reveal}">${[
        ["Harbour", "09:00", "Coffee, then the pier"],
        ["Lighthouse", "11:15", "Forty steps, one good view"],
        ["Old quarry", "14:40", "Swim if the wind drops"],
      ]
        .map(
          ([stop, time, note]) =>
            `<div class="stop"><b>${words(stop!)}</b><span>${time}</span><small>${escape(note!)}</small></div>`,
        )
        .join("")}</div></div>`,
    "data table": () =>
      `${heading("The week ahead")}<div class="scroll"><table${variants("table") ? ` class="table"` : ""}><thead><tr><th>Day</th><th>Stop</th><th>Drive</th></tr></thead><tbody><tr><td>Friday</td><td>Harbour</td><td>2 h 10</td></tr><tr><td>Saturday</td><td>Lighthouse</td><td>45 min</td></tr><tr><td>Sunday</td><td>Old quarry</td><td>1 h 30</td></tr></tbody></table></div>`,
    pricing: () =>
      heading("Pick a plan") +
      cards([
        ["Solo, free", "Two trips at a time."],
        ["Crew, 6 a month", "Unlimited trips for five people."],
        ["Club, 18 a month", "Shared calendars and exports."],
      ]),
    "frequently asked questions": () =>
      `${heading("Good to know")}<div class="stack"><details class="${reveal}"><summary>${words("Does it work without a signal?")}</summary><p>Maps and bookings stay on the phone.</p></details><details class="${reveal}"><summary>${words("Can friends edit the plan?")}</summary><p>Anyone with the link can add stops. You approve changes.</p></details></div>`,
    testimonials: () =>
      `<blockquote class="${reveal}"><p class="quote">“We stopped arguing about the route and started looking out of the window.”</p><footer>Sample quote</footer></blockquote>`,
    form: () =>
      `${heading("Start with a place")}<form id="form" class="${card}"><label>Where to?<input${variants("input") ? ` class="input"` : ""} name="place" placeholder="A town, a trail, a beach"></label><label>When?<input${variants("input") ? ` class="input"` : ""} type="date" name="day"></label><button class="${buttons[0]}">${words("Save the trip")}</button><p role="status"></p></form>`,
    "logo or image wall": () =>
      `<div class="wall${reveal}">${["Harbour", "Quarry", "Summit", "Tideline", "Old Town"].map((name) => `<span>${words(name)}</span>`).join("")}</div>`,
    "call to action": () =>
      `<div class="center${reveal}"><h2>${words("Where to next?")}</h2>${actions}</div>`,
    "content block": () =>
      `<div class="split top">${heading("Less planning, more road")}<div class="stack${reveal}"><p>Every stop keeps its own notes, tickets and photos, so nobody has to scroll through a group chat.</p><p class="lead">Change your mind on the way. The plan follows, and everyone sees the new time.</p></div></div>`,
  };
  const measured = (dna.pages[0]?.sections ?? []).flatMap((entry) => {
    const kind = entry.replace(/ ×\d+$/, "");
    return Object.hasOwn(sections, kind) ? [kind] : [];
  });
  // One of each kind is enough. A form and cards are always there to try.
  const order = [...new Set(["hero", ...measured, "feature grid", "form"])];
  const nav = dna.spacing.header;
  const links = `<a href="#more">${words("Features")}</a><a href="#form">${words("Plan")}</a>`;
  const body = order
    .map(
      (name, index) =>
        `<section${index === 1 ? ` id="more"` : ""}>${sections[name]!(index)}</section>`,
    )
    .join("\n");

  const other = otherTheme(dna);
  const named = other.dark ? "dark" : "light";
  const css = [
    cssTokens({ ...dna, color: { ...dna.color, dark: null } }),
    ...dna.components.components.map(componentCss),
  ]
    .join("\n")
    .replace(/</g, "");
  const otherCss = `:root { color-scheme: ${named}; ${Object.entries(
    other.colors,
  )
    .map(([role, hex]) => `--color-${role}: ${hex};`)
    .join(" ")} }
${other.recipes.join("\n")}
${other.dark ? ".button:hover { filter: brightness(1.12); }" : ""}`;
  const media = theme
    ? theme === named
      ? "all"
      : "not all"
    : other.measured
      ? "(prefers-color-scheme: dark)"
      : "not all";

  // Each narrower screen that was measured sets its own edges, headline and menu.
  const [wide, ...narrower] = [...dna.responsive.viewports].sort(
    (a, b) => b.width - a.width,
  );
  const menu = `header > nav { display: none; } .menu { display: block; }`;
  const oneColumn = `.split, .grid { grid-template-columns: minmax(0, 1fr); } .turned > :last-child { order: 0; }`;
  const screens = narrower.map((view, index) => {
    const above = (narrower[index - 1] ?? wide!).width;
    const until =
      dna.responsive.breakpoints
        .filter((at) => at > view.width && at < above)
        .sort((a, b) => b - a)[0] ?? Math.round((view.width + above) / 2);
    return `@media (max-width: ${until}px) {
  :root { --edge: ${clamp(view.sidePadding ?? 20, 12, 64)}px; }
  ${view.headingSize ? `h1 { font-size: ${clamp(view.headingSize, 24, Math.max(24, largest.size))}px; }` : ""}
  ${view.menuButton || !view.navLinks ? menu : "header > nav { display: flex; } .menu { display: none; }"}
  ${view.maxColumns < 2 ? oneColumn : ""}
}`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="content-security-policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Design preview</title>
<style>
${css}
* { box-sizing: border-box; }
:root { color-scheme: ${other.dark ? "light" : "dark"}; --edge: ${clamp(wide?.sidePadding ?? 24, 16, 48)}px; }
html { background: var(--color-background, #fff); color: var(--color-text, #111); }
body { margin: 0; font-family: var(--font-body, system-ui), system-ui, sans-serif; font-size: ${clamp(step("body")?.size ?? 16, 13, 20)}px; line-height: ${step("body")?.lineHeight ?? 1.55}; overflow-x: clip; }
h1, h2, h3, p, blockquote { margin: 0; text-wrap: pretty; }
h1, h2, h3, .quote { font-family: var(--font-heading, var(--font-body, system-ui)), system-ui, sans-serif; text-transform: ${casing}; overflow-wrap: break-word; }
${type("h1", largest, small)}
${type("h2", second)}
h3 { font-size: ${clamp(step("h3")?.size ?? 19, 15, 26)}px; font-weight: ${step("h3")?.weight ?? 600}; }
.lead { max-width: 58ch; color: var(--color-muted, inherit); }
header, section, .foot { width: min(${clamp(spacing.containerWidth ?? 1200, 640, 1440)}px, 100% - 2 * var(--edge)); margin-inline: auto; }
.bar { position: ${nav && /fixed|sticky/.test(nav.position) ? "sticky" : "static"}; top: 0; z-index: 2; background: ${shape.backdropBlur ? "color-mix(in srgb, var(--color-background, #fff) 80%, transparent)" : "var(--color-background, #fff)"}; ${shape.backdropBlur ? "backdrop-filter: blur(12px);" : ""} ${shape.depth.includes("borders") ? "border-bottom: 1px solid var(--color-border, #8884);" : ""} }
header { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: ${clamp(nav?.height ?? 64, 48, 96)}px; }
header > nav { display: flex; gap: 24px; }
header nav a { color: inherit; text-decoration: none; }
.menu { display: none; position: relative; margin-left: auto; }
.menu summary { padding: 10px 4px; }
.menu nav { position: absolute; right: 0; top: 100%; display: grid; min-width: 180px; padding: 8px; background: var(--color-background, #fff); border: 1px solid var(--color-border, #8884); border-radius: min(var(--radius-card, 0px), 16px); }
.menu nav a { padding: 12px; }
section { padding-block: ${clamp(spacing.sectionPadding || 72, 40, 104)}px; display: grid; gap: ${clamp(spacing.gap * 2, 20, 56)}px; }
.split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(24px, 5vw, 72px); align-items: center; }
.split > div:first-child, .head, .stack, .center { display: grid; gap: ${clamp(spacing.gap, 12, 28)}px; justify-items: start; }
.stack { justify-items: stretch; }
.center { justify-items: center; text-align: center; }
.turned > :last-child { order: -1; }
.top { align-items: start; }
.panel { background: var(--color-surface, #8881); border-radius: var(--radius-card, 0); padding: clamp(16px, 3vw, 32px); display: grid; gap: 12px; }
.stop { display: grid; grid-template-columns: 1fr auto; gap: 2px 16px; padding: 14px 16px; background: var(--color-background, #fff); border-radius: calc(var(--radius-card, 0px) * 0.6); }
.stop span { font-variant-numeric: tabular-nums; }
.stop small { color: var(--color-muted, inherit); grid-column: 1 / -1; }
.row { display: flex; flex-wrap: wrap; gap: 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, ${Math.round(1000 / columns)}px), 1fr)); gap: ${clamp(spacing.gap, 8, 40)}px; }
.art { aspect-ratio: 5 / 4; overflow: hidden; color: var(--color-accent, currentColor); background: ${scene ? "transparent" : "var(--color-surface, #8881)"}; border-radius: var(--radius-card, 0); }
.art svg, .art canvas { display: block; width: 100%; height: 100%; }
a.button, button.button { display: inline-flex; align-items: center; justify-content: center; width: auto; min-height: 40px; text-decoration: none; cursor: pointer; font-family: inherit; transition: all var(--duration, 150ms) var(--easing, ease); }
.button.plain { background: var(--color-accent, #111); color: var(--color-accent-text, var(--color-background, #fff)); border: 0; border-radius: var(--radius-control, 8px); padding: 10px 20px; }
.button.quiet { background: transparent; color: inherit; border: 1px solid var(--color-border, #888); border-radius: var(--radius-control, 8px); padding: 10px 20px; }
.button:hover { filter: brightness(${other.dark ? 0.94 : 1.12}); }
.button:active { transform: scale(0.98); }
:focus-visible { outline: 2px solid var(--color-accent, currentColor); outline-offset: 3px; }
article.card, form.card { display: grid; gap: 10px; align-content: start; width: auto; height: auto; min-height: 0; padding: max(20px, var(--space-gap, 20px)); transition: transform var(--duration, 200ms) var(--easing, ease), box-shadow var(--duration, 200ms) var(--easing, ease), opacity ${slow}ms ${easing}; }
.card.plain { background: var(--color-surface, #8881); border-radius: var(--radius-card, 12px); ${shape.depth.includes("borders") ? "border: 1px solid var(--color-border, #8884);" : ""} ${shape.depth.includes("shadows") ? "box-shadow: var(--shadow-1, none);" : ""} }
${counts?.hover && !still ? "article.card:hover { transform: translateY(-4px); }" : ""}
.badge { display: inline-flex; align-items: center; width: auto; height: auto; min-height: 22px; padding-inline: max(8px, 0.7em); }
form.card { max-width: 520px; gap: 18px; }
label { display: grid; gap: 6px; }
input { width: 100%; min-height: 44px; font: inherit; color: inherit; }
input:not(.input) { padding: 8px 12px; background: var(--color-background, #fff); border: 1px solid var(--color-border, #888); border-radius: min(var(--radius-control, 8px), 22px); }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 12px; text-align: left; border-bottom: 1px solid var(--color-border, #8884); }
.scroll { overflow-x: auto; }
section details { border-bottom: 1px solid var(--color-border, #8884); padding-block: 14px; }
summary { cursor: pointer; font-weight: 600; }
.quote { font-size: clamp(22px, 3vw, 36px); line-height: 1.3; max-width: 28ch; }
blockquote { display: grid; gap: 16px; }
.wall { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 24px; color: var(--color-muted, inherit); font-weight: 600; }
.foot { display: flex; justify-content: space-between; gap: 24px; flex-wrap: wrap; padding-block: 40px; color: var(--color-muted, inherit); }
${
  still
    ? ""
    : `@media (prefers-reduced-motion: no-preference) {
  ${
    reveals
      ? `.enter > * { animation: enter ${slow}ms ${easing} both; } .enter > :nth-child(2) { animation-delay: 80ms; } .enter > :nth-child(3) { animation-delay: 160ms; } .enter > :nth-child(4) { animation-delay: 240ms; }
  @keyframes enter { from { opacity: 0; transform: translateY(24px); } }
  .reveal:not(.in) { opacity: 0; transform: translateY(32px); }
  .reveal { transition: opacity ${slow}ms ${easing}, transform ${slow}ms ${easing}; }
  .grid > .reveal:nth-child(2) { transition-delay: 70ms; } .grid > .reveal:nth-child(3) { transition-delay: 140ms; }`
      : ""
  }
  ${counts?.scrollLinked ? `.art { animation: drift linear both; animation-timeline: view(); } @keyframes drift { from { transform: translateY(40px) scale(0.94); } 50% { transform: none; } to { transform: translateY(-40px); } }` : ""}
  ${counts?.pointer ? `.tilt.in, .tilt:not(.reveal) { transform: perspective(900px) rotateX(calc(var(--y, 0) * -5deg)) rotateY(calc(var(--x, 0) * 5deg)); }` : ""}
}`
}
${wide?.menuButton && !wide.navLinks ? menu : ""}
@media (max-width: 720px) { ${narrower.length ? "" : menu} }
${screens.join("\n")}
@media (max-width: 720px) { ${oneColumn} a.button, button.button { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
<style id="other-theme" media="${media}">${otherCss.replace(/</g, "")}</style>
</head>
<body>
<div class="bar"><header><strong>Wayfare</strong><nav aria-label="Sample">${links}</nav><details class="menu"><summary>${words("Menu")}</summary><nav aria-label="Sample menu">${links}</nav></details><a class="${buttons[0]}" href="#form">${words("Start")}</a></header></div>
<main>
${body}
</main>
<div class="foot"><span>Wayfare is a made-up product.</span><span>Tokens, components and movement come from the design.</span></div>
<script type="application/json" id="options">${JSON.stringify({ pointer: Boolean(counts?.pointer) && !still, scene, spin: !still, other: named }).replaceAll("<", "\\u003c")}</script>
<script>${previewScript}</script>
</body>
</html>
`;
}

/** The same for every design, so that a content security policy can name it. */
export const previewScript = `(${behave.toString()})(JSON.parse(document.getElementById("options").textContent));`;
