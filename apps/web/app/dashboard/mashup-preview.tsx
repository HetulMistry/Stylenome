import type { MashupPreview } from "@stylenome/api-client";
import { memo, useState } from "react";
import { Button } from "../ui/button";

export const Coast = memo(function Coast({
  accent,
  text,
  radius,
}: {
  accent: string;
  text: string;
  radius: number;
}) {
  return (
    <svg
      viewBox="0 0 400 120"
      width="100%"
      aria-hidden="true"
      style={{
        background: accent + "18",
        borderRadius: Math.min(16, radius),
      }}
    >
      <circle cx="300" cy="44" r="30" fill={accent} />
      {Array.from({ length: 20 }, (_, i) => (
        <path
          key={i}
          fill="none"
          stroke={text}
          strokeWidth="1.5"
          d={`M-10 ${52 + i * 4} Q90 ${-25 + i * 5} 197 ${55 + i * 3} T420 ${36 + i * 5}`}
        />
      ))}
    </svg>
  );
});

export function Sample({ data, name }: { data: MashupPreview; name: string }) {
  const [dark, setDark] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [saved, setSaved] = useState(false);
  const palette =
    dark && data.dark ? { ...data.colors, ...data.dark } : data.colors;
  const {
    background = "#ffffff",
    text = "#171717",
    accent = text,
    surface = background,
    border = text + "33",
  } = palette;
  const gap = Math.max(0, Math.min(data.gap, 64));
  const heading =
    data.person === "we"
      ? "Our field notes"
      : data.person === "you"
        ? "Your field notes"
        : "Field notes";
  return (
    <>
      <div className="mix-row">
        <Button
          variant="outline"
          size="sm"
          aria-pressed={mobile}
          onClick={() => setMobile(!mobile)}
        >
          {mobile ? "Full width" : "Phone width"}
        </Button>
        {data.dark && (
          <Button
            variant="outline"
            size="sm"
            aria-pressed={dark}
            onClick={() => setDark(!dark)}
          >
            {dark ? "Light palette" : "Dark palette"}
          </Button>
        )}
      </div>
      <div
        className="mix-paper"
        style={{
          background,
          color: text,
          fontFamily: data.body,
          maxWidth: mobile ? 320 : "100%",
          gap,
        }}
      >
        <div className="mix-row">
          <strong>{name.trim() || "New mashup"}</strong>
          <span>01 / 03</span>
        </div>
        <div
          style={{
            background: surface,
            borderRadius: data.cardRadius,
            border: data.depth.includes("borders")
              ? "1px solid " + border
              : "none",
            boxShadow: data.depth.includes("shadows")
              ? "0 6px 20px " + text + "20"
              : "none",
            padding: 16,
            display: "grid",
            gap,
          }}
        >
          <Coast accent={accent} text={text} radius={data.cardRadius} />
          <div>
            <div
              style={{
                fontFamily: data.heading,
                fontWeight: data.weight,
                fontSize: Math.min(
                  60,
                  Math.max(18, mobile ? data.mobileSize : data.size),
                ),
                lineHeight: 1.1,
                textTransform:
                  data.casing === "upper"
                    ? "uppercase"
                    : data.casing === "lower"
                      ? "lowercase"
                      : data.casing === "title"
                        ? "capitalize"
                        : "none",
              }}
            >
              {heading}
            </div>
            <p style={{ marginTop: 8 }}>
              A walking guide to the northern coast.
            </p>
          </div>
          <button
            type="button"
            className="mix-action"
            aria-pressed={saved}
            style={{
              background: accent,
              color: palette["accent-text"] ?? background,
              borderRadius: data.radius,
              transitionDuration: data.duration + "ms",
            }}
            onClick={() => setSaved(!saved)}
          >
            {saved ? "Saved to reading list" : "Save for later"}
          </button>
        </div>
      </div>
      <div className="mix-swatches">
        {Object.entries(palette).map(([role, hex]) => (
          <span
            key={role}
            style={{ background: hex }}
            title={role + " " + hex}
            aria-label={role + " " + hex}
          />
        ))}
      </div>
      <div className="mix-spec">
        <dl>
          <dt>Heading</dt>
          <dd>{data.heading.split(",")[0]}</dd>
          <dt>Spacing</dt>
          <dd>{data.gap}px</dd>
          <dt>Motion</dt>
          <dd>{data.duration}ms</dd>
          <dt>Components</dt>
          <dd>{data.components.join(", ") || "None detected"}</dd>
          <dt>Breakpoints</dt>
          <dd>
            {data.breakpoints.map((n) => n + "px").join(", ") ||
              "None detected"}
          </dd>
        </dl>
        {data.warnings.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    </>
  );
}
