import type { MashupPreview } from "@stylenome/api-client";
import { Monitor, Moon, Smartphone, Sun } from "lucide-react";
import { memo, useState } from "react";
import { Button } from "../ui/button";
import { ColorSwatch } from "./color-swatch";

const scenes = [
  "A walking guide to the northern coast.",
  "The last ferry leaves at sunset.",
  "A meteor shower over the headland.",
];

/** Scanned fonts are rarely installed here, so keep the browser off its serif default. */
export function fontStack(stack: string) {
  return /\b(serif|sans-serif|monospace|system-ui|cursive)\b/i.test(stack)
    ? stack
    : `${stack}, system-ui, sans-serif`;
}

export const Coast = memo(function Coast({
  accent,
  text,
  radius,
  scene = 0,
}: {
  accent: string;
  text: string;
  radius: number;
  scene?: number;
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
      <circle className="sun" cx="300" cy="44" r="30" fill={accent} />
      {scene === 1 && (
        <path
          fill={text}
          d="M170 44h42l-7 8h-28zM181 42v-7h18v7zM186 34v-6h4v6z"
        />
      )}
      {scene === 2 && (
        <g stroke={accent} strokeLinecap="round" strokeWidth="2">
          <path d="M94 6l-14 9M235 14l-30 19M344 16l-19 12" />
          <path d="M158 20h6m-3-3v6M286 32h5m-2.5-2.5v5M60 38h4m-2-2v4" />
        </g>
      )}
      <g fill="none" stroke={text} strokeWidth="1" strokeOpacity="0.35">
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d={`M-10 ${56 + i * 6} Q90 ${-20 + i * 8} 197 ${58 + i * 5} T420 ${40 + i * 7}`}
          />
        ))}
      </g>
    </svg>
  );
});

export function Sample({ data, name }: { data: MashupPreview; name: string }) {
  const [scene, setScene] = useState(0);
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
      <div className="mix-row preview-controls">
        <Button
          variant="outline"
          size="sm"
          aria-label="Full width"
          title="Full width"
          aria-pressed={!mobile}
          onClick={() => setMobile(false)}
        >
          <Monitor aria-hidden />
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="Phone width"
          title="Phone width"
          aria-pressed={mobile}
          onClick={() => setMobile(true)}
        >
          <Smartphone aria-hidden />
        </Button>
        {data.dark && (
          <Button
            variant="outline"
            size="sm"
            aria-label="Dark palette"
            title={dark ? "Light palette" : "Dark palette"}
            aria-pressed={dark}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
          </Button>
        )}
      </div>
      <div
        className="mix-paper"
        style={{
          background,
          color: text,
          fontFamily: fontStack(data.body),
          maxWidth: mobile ? 320 : "100%",
          gap,
        }}
      >
        <div className="mix-row">
          <strong>{name.trim() || "New mashup"}</strong>
          <span>0{scene + 1} / 03</span>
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
          <button
            type="button"
            className="coast"
            data-scene={scene}
            title="Next field note"
            aria-label="Next field note"
            onClick={() => setScene((scene + 1) % scenes.length)}
          >
            <Coast
              accent={accent}
              text={text}
              radius={data.cardRadius}
              scene={scene}
            />
          </button>
          <div>
            <div
              style={{
                fontFamily: fontStack(data.heading),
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
            <p style={{ marginTop: 8 }} aria-live="polite">
              {scenes[scene]}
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
        {Object.entries(palette)
          .filter(
            ([, hex], i, all) => all.findIndex(([, h]) => h === hex) === i,
          )
          .map(([role, hex]) => (
            <ColorSwatch key={role + hex} role={role} hex={hex} />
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
