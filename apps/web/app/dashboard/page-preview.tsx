import { accentText } from "@stylenome/api-client";
import { useEffect, useRef, useState } from "react";

// The widths a scan measures, so the page is shown as it was recorded.
const screens = [
  ["Phone", 390],
  ["Tablet", 768],
  ["Desktop", 1440],
] as const;
const themes = ["light", "dark"] as const;
export type PageTheme = (typeof themes)[number];

/** The theme a design opens in, from its background. */
export const ownTheme = (background = "#ffffff"): PageTheme =>
  accentText(background) === "#ffffff" ? "dark" : "light";

/**
 * A working sample page in a design. It runs in a frame with an origin of its
 * own, because its styles were measured on another website.
 */
export function PagePreview({
  page,
  own,
  dark,
  theme,
  setTheme,
}: {
  page: { src: string } | { srcDoc: string };
  /** The theme the design opens in. */
  own: PageTheme;
  /** Whether its dark theme was measured. */
  dark: boolean;
  theme: PageTheme;
  setTheme: (theme: PageTheme) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState<number>(() =>
    window.innerWidth <= 760 ? 390 : 1440,
  );
  const [room, setRoom] = useState(0);
  const scale = room ? Math.min(1, room / width) : 1;
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setRoom(entry!.contentRect.width),
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  // The frame has no origin to name, and the theme is no secret.
  const send = () => frame.current?.contentWindow?.postMessage(theme, "*");
  useEffect(send, [theme]);
  return (
    <div className="page-preview">
      <div className="preview-controls">
        <div className="segments" role="group" aria-label="Screen size">
          {screens.map(([name, size]) => (
            <button
              key={name}
              type="button"
              aria-pressed={width === size}
              onClick={() => setWidth(size)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="segments" role="group" aria-label="Page theme">
          {themes.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={theme === name}
              onClick={() => setTheme(name)}
            >
              {name === "light" ? "Light" : "Dark"}
            </button>
          ))}
        </div>
      </div>
      <div className="page-frame" style={{ maxWidth: width + 2 }}>
        <div ref={box}>
          <iframe
            ref={frame}
            title="Sample page in this design"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            onLoad={send}
            style={{
              width,
              height: `${100 / scale}%`,
              transform: `scale(${scale})`,
            }}
            {...page}
          />
        </div>
      </div>
      <p className="preview-note" role="status">
        {width} px wide
        {scale < 0.995 && `, shown at ${Math.round(scale * 100)}%`}.
        {theme !== own &&
          !(theme === "dark" && dark) &&
          ` No ${theme} theme was measured, so this one is worked out from the design’s colors.`}
      </p>
    </div>
  );
}
