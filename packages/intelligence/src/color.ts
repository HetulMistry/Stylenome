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

const polar = ([l, chroma, hue]: Triple): Triple => [
  l,
  chroma * Math.cos((hue * Math.PI) / 180),
  chroma * Math.sin((hue * Math.PI) / 180),
];

const spaces: Record<string, (input: Triple) => number[]> = {
  oklab,
  oklch: (input) => oklab(polar(input)),
  lab,
  lch: (input) => lab(polar(input)),
  "color(srgb": (input) => input,
};

/** Converts an opaque computed color to sRGB hex, clipping wider gamuts. */
export function normalizeColor(value: string): string | undefined {
  const rgb = /^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/.exec(value);
  if (rgb) {
    const channels = rgb.slice(1).map(Number);
    if (channels.some((channel) => channel > 255)) return undefined;
    return toHex(channels.map((channel) => channel / 255));
  }
  const modern =
    /^(oklab|oklch|lab|lch|color\(srgb)[( ]([-\d.e]+) ([-\d.e]+) ([-\d.e]+)\)$/.exec(
      value,
    );
  const convert = spaces[modern?.[1] ?? ""];
  if (!modern || !convert) return undefined;
  const input = modern.slice(2).map(Number) as Triple;
  return input.every(Number.isFinite) ? toHex(convert(input)) : undefined;
}
