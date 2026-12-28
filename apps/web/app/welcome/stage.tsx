import { useState, type CSSProperties, type ReactNode } from "react";
import type { CustomTheme } from "../ui/themes/palette";
import { applyTheme, isActive, useThemeState } from "../ui/themes/store";

type Fill = "ink" | "accent" | "quiet" | "tint" | "surface";
/** Left, top, width, height and corner in hundredths of the stage's width. */
type Part = [number, number, number, number, number, Fill, ReactNode?];

const copy = <i className="copy" />;

/** The sample page, as two parts for each swatch it later turns into. */
const parts: [Part, Part][] = [
  [
    [14, 60, 22.4, 12, 1.6, "surface", copy],
    [14, 11, 4, 4, 0.8, "accent"],
  ],
  [
    [14, 21, 41, 7, 0.8, "ink", <b key="h1">Fixture Studio</b>],
    [14, 39.4, 34, 1.8, 0.9, "quiet"],
  ],
  [
    [14, 30.4, 28, 5.6, 0.8, "ink", <b key="h2">Brand colors</b>],
    [14, 48, 17, 6, 1.4, "accent"],
  ],
  [
    [38.8, 60, 22.4, 12, 1.6, "surface", copy],
    [39, 12.2, 8, 1.6, 0.8, "quiet"],
  ],
  [
    [58, 22, 28, 32, 2, "tint", <i key="art" className="art" />],
    [50, 12.2, 8, 1.6, 0.8, "quiet"],
  ],
  [
    [73, 10.4, 13, 5.2, 1.3, "ink"],
    [61, 12.2, 8, 1.6, 0.8, "quiet"],
  ],
  [
    [63.6, 60, 22.4, 12, 1.6, "surface", copy],
    [14, 43, 27, 1.8, 0.9, "quiet"],
  ],
];

/** What a scan of the bundled fixture measures, drawn over the same places. */
const measured: [number, number, number, number, string?][] = [
  [14, 11, 4, 4],
  [14, 20.6, 41, 7.8, "h1 32px"],
  [14, 30, 28, 6.4, "h2 24px"],
  [14, 38.4, 34, 7.4, "16px Arial"],
  [14, 48, 17, 6, "#294dc4"],
  [14, 60, 22.4, 12, "radius 8px"],
  [38.8, 60, 22.4, 12, "padding 16px"],
  [39, 11, 30, 4],
  [58, 22, 28, 32],
  [63.6, 60, 22.4, 12],
  [73, 10.4, 13, 5.2],
];

/** What the beam passes, from left to right. */
const findings: [number, string][] = [
  [3, "body › background: #f4f6fb"],
  [25, "button › background: #294dc4"],
  [39, "h2 › font-size: 24px"],
  [57, "h1 › font-size: 32px"],
  [66, "article › padding: 16px"],
  [101, "article › border-radius: 8px"],
];

const place = (x: number, y: number, width: number, height: number) => ({
  "--px": x,
  "--py": y,
  "--pw": width,
  "--ph": height,
});

/** The picture beside the steps. The same pieces play all three. */
export function Stage({
  step,
  themes,
  address,
  busy,
}: {
  step: number;
  /** One for each of the seven swatches. */
  themes: CustomTheme[];
  address: string;
  busy: boolean;
}) {
  const theme = useThemeState();
  const [held, setHeld] = useState<number>();
  // At first the beam rests between the two words of the headline.
  const scan = held ?? 32;
  const finding = findings.find(([end]) => scan < end)![1];
  return (
    <div className="stage-frame">
      <div
        className="stage"
        data-step={step}
        data-busy={busy}
        data-held={held !== undefined}
        style={{ "--scan": scan / 100 } as CSSProperties}
      >
        <p className="sheet-name" aria-hidden>
          {step === 2 ? address || "example.com" : "Sample page"}
        </p>
        <div className="sheet" />
        {themes.map((item, i) => (
          <div
            key={item.id}
            className="blade"
            aria-hidden
            data-picked={isActive(theme, item)}
            style={
              {
                "--i": i - 3,
                "--theme-paper": item.bg,
                "--theme-ink": item.accent,
              } as CSSProperties
            }
            // A shortcut for the pointer. The buttons beside the stage do this too.
            onClick={() => applyTheme(item)}
          >
            {parts[i]!.map(([x, y, width, height, corner, fill, detail], j) => (
              <span
                key={j}
                className={j ? "piece ink" : "piece"}
                style={
                  {
                    ...place(x, y, width, height),
                    "--pr": corner,
                    "--pf": `var(--page-${fill})`,
                    "--n": i * 2 + j,
                  } as CSSProperties
                }
              >
                {detail}
              </span>
            ))}
          </div>
        ))}
        <div className="spec" aria-hidden>
          {measured.map(([x, y, width, height, label]) => (
            <span
              key={`${x} ${y}`}
              style={place(x, y, width, height) as CSSProperties}
            >
              {label}
            </span>
          ))}
        </div>
        <input
          type="range"
          className="beam"
          aria-label="Scan position"
          aria-valuetext={finding}
          inert={step !== 0}
          value={scan}
          onChange={(event) => setHeld(event.target.valueAsNumber)}
        />
      </div>
      <p className="stage-note">
        <span inert={step !== 0}>
          {held === undefined ? "Drag the beam to read the page" : finding}
        </span>
      </p>
    </div>
  );
}
