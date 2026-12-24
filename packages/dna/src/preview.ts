import { contrast } from "./analyze.js";
import { cssTokens } from "./tokens.js";
import { componentCss } from "./render.js";
import type { SiteDna } from "./model.js";

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** Runs in the preview. It must not use anything outside its own body. */
function behave(options: { pointer: boolean; scene: boolean; spin: boolean }) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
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
  if (still.matches) addEventListener("scroll", draw);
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
  dna: SiteDna,
  { theme }: { theme?: "light" | "dark" | undefined } = {},
) {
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
  const body = order
    .map(
      (name, index) =>
        `<section${index === 1 ? ` id="more"` : ""}>${sections[name]!(index)}</section>`,
    )
    .join("\n");

  // Component recipes are measured in the light theme, and a dark palette can
  // lack a surface that its own text is readable on.
  const inDark = (role: string) =>
    dna.color.dark?.find((entry) => entry.role === role)?.hex;
  const surface = inDark("surface");
  const night = inDark("text");
  const dim =
    "color-mix(in srgb, var(--color-text) 10%, var(--color-background))";
  const darkFixes = dna.color.dark
    ? `
@media (prefers-color-scheme: dark) {
  :root {${night ? "" : " --color-text: #f2f2f2;"}${surface && contrast(surface, night ?? "#f2f2f2") >= 4.5 ? "" : ` --color-surface: ${dim};`} }
  .badge { color: var(--color-text); background: ${dim}; }
}`
    : "";
  const css = `${cssTokens(dna)}
${dna.components.components.map(componentCss).join("\n")}${darkFixes}`.replace(
    /</g,
    "",
  );
  // The dark tokens sit in a media query, which a chosen theme has to override.
  const themed =
    theme && dna.color.dark
      ? css.replaceAll(
          "@media (prefers-color-scheme: dark)",
          theme === "dark" ? "@media all" : "@media not all",
        )
      : css;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="content-security-policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Design preview</title>
<style>
${themed}
* { box-sizing: border-box; }
html { background: var(--color-background, #fff); color: var(--color-text, #111); }
body { margin: 0; font-family: var(--font-body, system-ui), system-ui, sans-serif; font-size: ${clamp(step("body")?.size ?? 16, 13, 20)}px; line-height: ${step("body")?.lineHeight ?? 1.55}; overflow-x: clip; }
h1, h2, h3, p, blockquote { margin: 0; text-wrap: pretty; }
h1, h2, h3, .quote { font-family: var(--font-heading, var(--font-body, system-ui)), system-ui, sans-serif; text-transform: ${casing}; }
${type("h1", largest, small)}
${type("h2", second)}
h3 { font-size: ${clamp(step("h3")?.size ?? 19, 15, 26)}px; font-weight: ${step("h3")?.weight ?? 600}; }
.lead { max-width: 58ch; color: var(--color-muted, inherit); }
header, section, .foot { width: min(${clamp(spacing.containerWidth ?? 1200, 640, 1440)}px, 100% - ${clamp((dna.responsive.viewports[0]?.sidePadding ?? 24) * 2, 32, 96)}px); margin-inline: auto; }
.bar { position: ${nav && /fixed|sticky/.test(nav.position) ? "sticky" : "static"}; top: 0; z-index: 2; background: ${shape.backdropBlur ? "color-mix(in srgb, var(--color-background, #fff) 80%, transparent)" : "var(--color-background, #fff)"}; ${shape.backdropBlur ? "backdrop-filter: blur(12px);" : ""} ${shape.depth.includes("borders") ? "border-bottom: 1px solid var(--color-border, #8884);" : ""} }
header { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: ${clamp(nav?.height ?? 64, 48, 96)}px; }
header nav { display: flex; gap: 24px; }
header nav a { color: inherit; text-decoration: none; }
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
.button:hover { filter: brightness(${dna.color.dark && theme === "dark" ? 1.12 : 0.94}); }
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
details { border-bottom: 1px solid var(--color-border, #8884); padding-block: 14px; }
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
@media (max-width: 720px) { .split { grid-template-columns: minmax(0, 1fr); } .turned > :last-child { order: 0; } header nav { display: none; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<div class="bar"><header><strong>Wayfare</strong><nav aria-label="Sample"><a href="#more">${words("Features")}</a><a href="#form">${words("Plan")}</a></nav><a class="${buttons[0]}" href="#form">${words("Start")}</a></header></div>
<main>
${body}
</main>
<div class="foot"><span>Wayfare is a made-up product.</span><span>Tokens, components and movement come from the design.</span></div>
<script>(${behave.toString()})(${JSON.stringify({ pointer: Boolean(counts?.pointer) && !still, scene, spin: !still })});</script>
</body>
</html>
`;
}
