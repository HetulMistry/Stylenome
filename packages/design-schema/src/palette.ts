const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [
    number,
    number,
  ];
  return (high + 0.05) / (low + 0.05);
};
export const chroma = (hex: string) => {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return (Math.max(...channels) - Math.min(...channels)) / 255;
};
/** Rotates a color around the hue wheel, keeping saturation and lightness. */
export function rotateHue(hex: string, degrees: number) {
  const [r, g, b] = [1, 3, 5].map(
    (at) => parseInt(hex.slice(at, at + 2), 16) / 255,
  ) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (!delta) return hex;
  const hue =
    max === r
      ? ((g - b) / delta) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  const next = (((hue * 60 + degrees) % 360) + 360) % 360;
  const x = delta * (1 - Math.abs(((next / 60) % 2) - 1));
  const sector = [
    [delta, x, 0],
    [x, delta, 0],
    [0, delta, x],
    [0, x, delta],
    [x, 0, delta],
    [delta, 0, x],
  ][Math.floor(next / 60)]!;
  return `#${sector
    .map((value) =>
      Math.round((value + min) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function shiftedColor(hex: string, degrees: number) {
  return degrees && chroma(hex) > 0.15 ? rotateHue(hex, degrees) : hex;
}
export function accentText(accent: string) {
  return contrast(accent, "#ffffff") >= contrast(accent, "#111111")
    ? "#ffffff"
    : "#111111";
}
export function contrastWarnings({
  text,
  background,
  accent,
}: Record<string, string | undefined>) {
  const notes: string[] = [];
  if (text && background && contrast(text, background) < 4.5)
    notes.push("Text and background fall below AA contrast. Adjust them.");
  if (accent && background && contrast(accent, background) < 3)
    notes.push("The accent is faint on the background. Darken or lighten it.");
  return notes;
}
