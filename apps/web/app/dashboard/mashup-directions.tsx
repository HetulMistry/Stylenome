import { Coast, fontStack } from "./mashup-preview";
import { memo } from "react";
import {
  accentText,
  contrastWarnings,
  shiftedColor,
  type MashupDirection,
  type MashupPreview,
  type MashupRequest,
} from "@stylenome/api-client";

type Tokens = Record<string, MashupPreview>;

export function composePreview(
  tokens: Tokens,
  draft: MashupRequest,
): MashupPreview | undefined {
  const { sources, accent, hueShift = 0, radius, gap, duration } = draft;
  const color = tokens[sources.color],
    type = tokens[sources.typography],
    spacing = tokens[sources.spacing],
    shape = tokens[sources.shape],
    components = tokens[sources.components],
    motion = tokens[sources.motion],
    responsive = tokens[sources.responsive],
    voice = tokens[sources.voice];
  if (
    !color ||
    !type ||
    !spacing ||
    !shape ||
    !components ||
    !motion ||
    !responsive ||
    !voice
  )
    return;
  function palette(base: Record<string, string>) {
    const result = Object.fromEntries(
      Object.entries(base).map(([role, hex]) => [
        role,
        shiftedColor(hex, hueShift),
      ]),
    );
    if (accent) {
      result.accent = accent;
      result["accent-text"] = accentText(accent);
    }
    return result;
  }
  const colors = palette(color.colors);
  return {
    version: 1,
    colors,
    dark: color.dark ? palette(color.dark) : null,
    body: type.body,
    heading: type.heading,
    size: type.size,
    weight: type.weight,
    mobileSize: type.mobileSize,
    radius: radius ?? shape.radius,
    cardRadius: radius ?? shape.cardRadius,
    depth: shape.depth,
    gap: gap ?? spacing.gap,
    components: components.components,
    duration: duration ?? motion.duration,
    breakpoints: responsive.breakpoints,
    casing: voice.casing,
    person: voice.person,
    warnings: contrastWarnings(colors),
  };
}

export const Directions = memo(function Directions({
  choices,
  tokens,
  selected,
  choose,
  disabled,
}: {
  choices: MashupDirection[];
  tokens: Tokens;
  selected: number;
  choose: (choice: MashupDirection) => void;
  disabled: boolean;
}) {
  return (
    <div className="mix-options" role="group" aria-label="Design directions">
      {choices.map((choice, i) => {
        const { draft, origin } = choice;
        const data = composePreview(tokens, draft);
        if (!data) return null;
        const {
          background = "#ffffff",
          text = "#171717",
          accent = text,
          surface = background,
        } = data.colors;
        return (
          <button
            key={i}
            type="button"
            className="mix-option"
            aria-pressed={selected === i}
            disabled={disabled}
            onClick={() => {
              if (selected !== i) choose(choice);
            }}
          >
            <span
              className="mix-proof"
              style={{
                background: surface,
                color: text,
                gap: Math.min(12, data.gap / 2),
              }}
            >
              <Coast accent={accent} text={text} radius={data.cardRadius} />
              <span className="mix-mini">
                <span
                  style={{
                    fontFamily: fontStack(data.heading),
                    fontWeight: data.weight,
                    fontSize: Math.min(19, Math.max(14, data.size * 0.4)),
                    textTransform:
                      data.casing === "upper"
                        ? "uppercase"
                        : data.casing === "lower"
                          ? "lowercase"
                          : "none",
                  }}
                >
                  Field notes
                </span>
                <span
                  style={{
                    background: accent,
                    color: data.colors["accent-text"] ?? accentText(accent),
                    borderRadius: data.radius,
                    fontFamily: fontStack(data.body),
                  }}
                >
                  Save
                </span>
              </span>
            </span>
            <span className="mix-caption">
              <strong>{draft.name}</strong>
              <small>{origin === "ai" ? "AI" : "Measured"}</small>
            </span>
            <span className="mix-metrics">
              {data.gap}px gap /{" "}
              {data.radius === 9999 ? "Pill" : data.radius + "px radius"}
            </span>
          </button>
        );
      })}
    </div>
  );
});
