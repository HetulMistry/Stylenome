import type { CSSProperties } from "react";

/**
 * Looks only. These values come from another website, so nothing here can move
 * a sample out of its stage, and addresses are refused so nothing is loaded.
 */
const allowed =
  /^(background|background-color|color|padding|font-size|font-weight|height|opacity|text-transform|text-decoration|box-shadow|border(-(top|right|bottom|left))?|border-(radius|color|width|style))$/;
const loads = /url\(|image-set|src\(|image\(|\\/i;
/** Only the color roles are known here. */
const unknown = /var\((?!--color-)/i;

/** The style of a sample, with the rules of a state laid over it. */
export function applied(
  style: Record<string, string>,
  rules: string[] = [],
): CSSProperties {
  const entries = [
    ...Object.entries(style),
    ...rules.flatMap((rule) =>
      // shortcut: a semicolon inside a string or a gradient splits a rule in
      // two, parse the CSS if a state ever needs one.
      rule.split(";").map((part) => {
        const colon = part.indexOf(":");
        return [
          part.slice(0, colon).trim().toLowerCase(),
          part
            .slice(colon + 1)
            .replace(/!important/i, "")
            .trim(),
        ] as const;
      }),
    ),
  ];
  return Object.fromEntries(
    entries
      .filter(
        ([property, value]) =>
          value &&
          allowed.test(property) &&
          !loads.test(value) &&
          !unknown.test(value),
      )
      .map(([property, value]) => [
        property.replace(/-([a-z])/g, (_, letter: string) =>
          letter.toUpperCase(),
        ),
        value,
      ]),
  );
}
