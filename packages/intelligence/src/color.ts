type Triple = [number, number, number];

const toHex = (channels: number[]) =>
  "#" +
  channels
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

const gamma = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

function oklab([l, a, b]: Triple): number[] {
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ].map(gamma);
}

// CIE Lab uses the D50 white point, so the matrix includes adaptation to sRGB's D65.
function lab([l, a, b]: Triple): number[] {
  const fy = (l + 16) / 116;
  const expand = (f: number) =>
    f ** 3 > 216 / 24389 ? f ** 3 : (116 * f - 16) / (24389 / 27);
  const x = 0.9642956764 * expand(fy + a / 500);
  const y = expand(fy);
  const z = 0.8251046025 * expand(fy - b / 200);
  return [
    3.1341358529 * x - 1.6173863321 * y - 0.4906619461 * z,
    -0.9787954765 * x + 1.9162543774 * y + 0.0334428734 * z,
    0.0719553899 * x - 0.2289767598 * y + 1.4053860351 * z,
  ].map(gamma);
}

// Display P3 shares sRGB's transfer curve and white point.
function displayP3(input: Triple): number[] {
  const [r, g, b] = input.map(linear) as Triple;
  return [
    1.2249401763 * r - 0.2249401763 * g,
    -0.0420569547 * r + 1.0420569547 * g,
    -0.0196375546 * r - 0.0786360456 * g + 1.0982736001 * b,
  ].map(gamma);
}

function hsl([hue, saturation, lightness]: Triple): number[] {
  const spread = saturation * Math.min(lightness, 1 - lightness);
  return [0, 8, 4].map((offset) => {
    const at = (((offset + hue / 30) % 12) + 12) % 12;
    return lightness - spread * Math.max(-1, Math.min(at - 3, 9 - at, 1));
  });
}

const linear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

const polar = ([l, chroma, hue]: Triple): Triple => [
  l,
  chroma * Math.cos((hue * Math.PI) / 180),
  chroma * Math.sin((hue * Math.PI) / 180),
];

/** What 100% means for each channel, and how the channels become sRGB. */
const spaces: Record<
  string,
  { full: Triple; convert: (input: Triple) => number[] }
> = {
  rgb: { full: [255, 255, 255], convert: (input) => input.map((v) => v / 255) },
  hsl: { full: [360, 1, 1], convert: hsl },
  oklab: { full: [1, 0.4, 0.4], convert: oklab },
  oklch: { full: [1, 0.4, 360], convert: (input) => oklab(polar(input)) },
  lab: { full: [100, 125, 125], convert: lab },
  lch: { full: [100, 150, 360], convert: (input) => lab(polar(input)) },
  srgb: { full: [1, 1, 1], convert: (input) => input },
  "srgb-linear": { full: [1, 1, 1], convert: (input) => input.map(gamma) },
  "display-p3": { full: [1, 1, 1], convert: displayP3 },
};

export interface Color {
  /** Six-digit sRGB, without the alpha. */
  hex: string;
  alpha: number;
}

const known = new Map<string, Color | undefined>();

/** Reads a CSS color, clipping wider gamuts to sRGB. */
export function parseColor(value: string): Color | undefined {
  if (known.has(value)) return known.get(value);
  const color = readColor(value.trim().toLowerCase());
  // Computed styles repeat a few hundred colors thousands of times.
  if (known.size >= 5_000) known.clear();
  known.set(value, color);
  return color;
}

function readColor(value: string): Color | undefined {
  if (value === "transparent") return { hex: "#000000", alpha: 0 };
  if (value === "black") return { hex: "#000000", alpha: 1 };
  if (value === "white") return { hex: "#ffffff", alpha: 1 };
  if (/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(value)) {
    const digits = value.slice(1);
    const full =
      digits.length < 6 ? [...digits].map((d) => d + d).join("") : digits;
    return {
      hex: `#${full.slice(0, 6)}`,
      alpha: full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1,
    };
  }
  const match = /^([a-z]+)\(([^()]*)\)$/.exec(value);
  if (!match) return undefined;
  const parts = match[2]!.split(/[\s,/]+/).filter(Boolean);
  const name =
    match[1] === "color" ? parts.shift()! : match[1]!.replace(/a$/, "");
  const space = spaces[name];
  if (!space || parts.length < 3 || parts.length > 4) return undefined;
  const read = (part: string, full: number) => {
    if (part === "none") return 0;
    if (!/^[-+]?(\d*\.)?\d+(e[-+]?\d+)?(%|deg)?$/.test(part)) return NaN;
    const number = parseFloat(part);
    return part.endsWith("%") ? (number / 100) * full : number;
  };
  const input = parts
    .slice(0, 3)
    .map((part, index) => read(part, space.full[index]!)) as Triple;
  const alpha = parts[3] === undefined ? 1 : read(parts[3], 1);
  if (![...input, alpha].every(Number.isFinite)) return undefined;
  if (name === "rgb" && input.some((channel) => channel < 0 || channel > 255))
    return undefined;
  return {
    hex: toHex(space.convert(input)),
    alpha: Math.min(1, Math.max(0, alpha)),
  };
}

/** Converts an opaque computed color to sRGB hex. */
export function normalizeColor(value: string): string | undefined {
  const color = parseColor(value);
  return color?.alpha === 1 ? color.hex : undefined;
}

const channels = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/** The color a reader sees when `top` is painted over an opaque color. */
export function composite({ hex, alpha }: Color, under: string): string {
  if (alpha === 1) return hex;
  const base = channels(under);
  return toHex(
    channels(hex).map((channel, i) => channel * alpha + base[i]! * (1 - alpha)),
  );
}

/** Rewrites every color function inside a CSS value as short sRGB. */
export const tidyColors = (value: string) =>
  value.replace(
    /\b(?:rgba?|hsla?|oklab|oklch|lab|lch|color)\([^()]*\)/gi,
    (found) => {
      const color = parseColor(found);
      if (!color) return found;
      if (color.alpha === 1) return color.hex;
      const [r, g, b] = channels(color.hex).map((v) => Math.round(v * 255));
      return `rgba(${r}, ${g}, ${b}, ${Number(color.alpha.toFixed(3))})`;
    },
  );
