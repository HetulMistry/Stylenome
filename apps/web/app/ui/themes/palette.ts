/**
 * Theme colors as plain functions. A theme is an accent and a background; every
 * other color token is derived from those two and kept readable.
 */

export type Mode = "light" | "dark";

export interface CustomTheme {
  id: string;
  name: string;
  base: Mode;
  accent: string;
  bg: string;
}

const preset = (
  id: string,
  name: string,
  base: Mode,
  accent: string,
  bg: string,
): CustomTheme => ({ id, name, base, accent, bg });

/** The presets of hetulmistry.tech. */
export const presets: CustomTheme[] = [
  preset("dracula", "Dracula", "dark", "#bd93f9", "#282a36"),
  preset("nord", "Nord", "dark", "#88c0d0", "#2e3440"),
  preset("monokai", "Monokai", "dark", "#a6e22e", "#272822"),
  preset("gruvbox", "Gruvbox", "dark", "#fabd2f", "#282828"),
  preset("synthwave", "Synthwave", "dark", "#ff4fd8", "#1a1033"),
  preset("matrix", "Matrix", "dark", "#00ff41", "#020a04"),
  preset("tokyo-night", "Tokyo Night", "dark", "#7aa2f7", "#1a1b26"),
  preset("catppuccin-mocha", "Catppuccin Mocha", "dark", "#cba6f7", "#1e1e2e"),
  preset("rose-pine", "Rosé Pine", "dark", "#ebbcba", "#191724"),
  preset("one-dark", "One Dark", "dark", "#61afef", "#282c34"),
  preset("github-dark", "GitHub Dark", "dark", "#58a6ff", "#0d1117"),
  preset("ayu-mirage", "Ayu Mirage", "dark", "#ffcc66", "#1f2430"),
  preset("cyberpunk", "Cyberpunk", "dark", "#fcee09", "#0b0614"),
  preset("everforest", "Everforest", "dark", "#a7c080", "#2d353b"),
  preset("kanagawa", "Kanagawa", "dark", "#e6c384", "#1f1f28"),
  preset("material-ocean", "Material Ocean", "dark", "#82aaff", "#0f111a"),
  preset("night-owl", "Night Owl", "dark", "#7fdbca", "#011627"),
  preset("palenight", "Palenight", "dark", "#c792ea", "#292d3e"),
  preset("vampire", "Vampire", "dark", "#ff3b5c", "#0e0a0d"),
  preset("oled", "OLED Black", "dark", "#22d3ee", "#000000"),
  preset("sunset", "Sunset", "dark", "#fb923c", "#1c1210"),
  preset("aurora", "Aurora", "dark", "#34d399", "#06141a"),
  preset("solarized-light", "Solarized Light", "light", "#268bd2", "#fdf6e3"),
  preset("catppuccin-latte", "Catppuccin Latte", "light", "#8839ef", "#eff1f5"),
  preset("github-light", "GitHub Light", "light", "#0969da", "#f6f8fa"),
  preset("rose-pine-dawn", "Rosé Pine Dawn", "light", "#d7827e", "#faf4ed"),
  preset("paper", "Paper", "light", "#b45309", "#f5efe3"),
  preset("mint", "Mint", "light", "#059669", "#eefaf3"),
  preset("sakura", "Sakura", "light", "#db2777", "#fdf2f6"),
  preset("lavender", "Lavender", "light", "#7c3aed", "#f4f1fb"),
];

/** The plain light and dark themes, matching globals.css. */
export const builtins: CustomTheme[] = [
  preset("light", "Light", "light", "#253fbd", "#fdfdfd"),
  preset("dark", "Dark", "dark", "#9db0ff", "#121215"),
];

export const accentSwatches = [
  "#38bdf8",
  "#22d3ee",
  "#34d399",
  "#a3e635",
  "#facc15",
  "#fb923c",
  "#f87171",
  "#fb7185",
  "#f472b6",
  "#c084fc",
  "#818cf8",
  "#60a5fa",
];
export const backgroundSwatches: Record<Mode, string[]> = {
  dark: [
    "#000000",
    "#07080b",
    "#0d1117",
    "#1a1b26",
    "#282a36",
    "#2e3440",
    "#1e1e2e",
    "#1a1033",
  ],
  light: [
    "#ffffff",
    "#f4f7fb",
    "#f6f8fa",
    "#eff1f5",
    "#faf4ed",
    "#fdf6e3",
    "#eefaf3",
    "#fdf2f6",
  ],
};

const hex = /^#[0-9a-f]{6}$/i;

const channels = (color: string) =>
  [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

/** Moves `from` toward `to` by a share between 0 and 1. */
export function mix(from: string, to: string, share: number) {
  const end = channels(to);
  return `#${channels(from)
    .map((value, index) =>
      Math.round(value + (end[index]! - value) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function luminance(color: string) {
  const [r, g, b] = channels(color).map((value) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

/** Black or white, whichever stands out more on the color. */
const pole = (color: string) =>
  contrast(color, "#ffffff") > contrast(color, "#000000")
    ? "#ffffff"
    : "#000000";

export const modeOf = (bg: string): Mode =>
  pole(bg) === "#ffffff" ? "dark" : "light";

/** Shifts a color just far enough to reach the contrast ratio. */
export function readable(color: string, against: string, ratio: number) {
  const target = pole(against);
  for (let share = 0; share < 1; share += 0.05) {
    const shifted = mix(color, target, share);
    if (contrast(shifted, against) >= ratio) return shifted;
  }
  return target;
}

/** The CSS custom properties that repaint the whole interface. */
export function tokens({ accent, bg }: CustomTheme): Record<string, string> {
  const dark = modeOf(bg) === "dark";
  const ink = dark ? "#ececf0" : "#161618";
  const subtle = mix(bg, ink, 0.06);
  const foreground = readable(ink, subtle, 7);
  return {
    "--color-background": bg,
    "--color-surface": mix(bg, "#ffffff", dark ? 0.04 : 0.6),
    "--color-subtle": subtle,
    "--color-line": mix(bg, ink, 0.1),
    "--color-border": mix(bg, ink, 0.16),
    "--color-field": readable(mix(bg, ink, 0.45), bg, 3),
    "--color-foreground": foreground,
    "--color-muted": readable(mix(foreground, bg, 0.35), subtle, 4.5),
    "--color-soft-text": readable(mix(foreground, bg, 0.18), subtle, 4.5),
    "--color-accent": readable(accent, subtle, 4.5),
    "--color-danger": readable(dark ? "#ff8f82" : "#a3271c", subtle, 4.5),
    "--color-hairline": `${foreground}24`,
    "--ring-inner": mix(bg, ink, 0.06),
    "--ring-outer": mix(bg, ink, 0.11),
    "--scroll-track": mix(bg, ink, 0.03),
    "--scroll-thumb": mix(bg, ink, 0.28),
  };
}

export const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "custom";

/** Accepts stored or pasted data. The light or dark base follows the background. */
export function sanitize(raw: unknown): CustomTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const { id, name, accent, bg, background } = raw as Record<string, unknown>;
  const paper = bg ?? background;
  if (typeof accent !== "string" || typeof paper !== "string") return null;
  if (!hex.test(accent) || !hex.test(paper)) return null;
  const text = (value: unknown) =>
    typeof value === "string" && value ? value.slice(0, 32) : "custom";
  return {
    id: text(id),
    name: text(name),
    base: modeOf(paper),
    accent: accent.toLowerCase(),
    bg: paper.toLowerCase(),
  };
}

/** A random hue with a background tinted to match. */
export function randomTheme(base: Mode): CustomTheme {
  const hsl = (hue: number, saturation: number, lightness: number) => {
    const reach =
      (saturation / 100) * Math.min(lightness / 100, 1 - lightness / 100);
    const channel = (n: number) => {
      const k = (n + hue / 30) % 12;
      const value =
        lightness / 100 - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(255 * value)
        .toString(16)
        .padStart(2, "0");
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
  };
  const hue = Math.floor(Math.random() * 360);
  const offset = Math.random() < 0.5 ? 0 : 150 + Math.floor(Math.random() * 60);
  const dark = base === "dark";
  return {
    id: "custom",
    name: "random",
    base,
    accent: hsl((hue + offset) % 360, 85, dark ? 66 : 42),
    bg: dark
      ? hsl(hue, 32, 8 + Math.floor(Math.random() * 6))
      : hsl(hue, 45, 95),
  };
}
