import type { LibraryItem } from "@stylenome/api-client";
import { channels, hex } from "../ui/themes/palette";

export interface Ink {
  hex: string;
  designs: LibraryItem[];
}

/** More slats than this are too thin to tell apart or press. */
const most = 36;
/** Channel steps between two colors that read as the same ink. */
const near = 12;

const same = (a: string, b: string) => {
  const other = channels(b);
  return channels(a).every((value, i) => Math.abs(value - other[i]!) <= near);
};

/** Neutrals run from dark to light, then the hues follow the color wheel. */
function position(color: string) {
  const [r, g, b] = channels(color) as [number, number, number];
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range < 40) return (r + g + b) / 765 - 1;
  const sector =
    max === r
      ? ((g - b) / range + 6) % 6
      : max === g
        ? (b - r) / range + 2
        : (r - g) / range + 4;
  return sector;
}

/** The colors a set of designs share, with the designs that use each one. */
export function indexInks(items: LibraryItem[], limit = most): Ink[] {
  const inks: Ink[] = [];
  for (const item of items)
    for (const color of item.palette) {
      if (!hex.test(color)) continue;
      const ink = inks.find((entry) => same(entry.hex, color));
      if (!ink) inks.push({ hex: color, designs: [item] });
      else if (!ink.designs.includes(item)) ink.designs.push(item);
    }
  return inks
    .sort((a, b) => b.designs.length - a.designs.length)
    .slice(0, limit)
    .sort((a, b) => position(a.hex) - position(b.hex));
}
