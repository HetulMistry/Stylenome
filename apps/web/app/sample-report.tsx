"use client";

import { useState, type ReactNode } from "react";
import {
  Check,
  CodeXml,
  Copy,
  Download,
  Globe,
  Moon,
  Palette,
  Sun,
  Type,
} from "lucide-react";
import { Button, buttonVariants } from "./ui/button";
import { Spectrum } from "./spectrum";

// The two color schemes and example selectors from the bundled Fixture Studio.
export type Token = {
  selector: string;
  property: string;
  value: string;
  darkValue?: string;
};

const colors = [
  {
    value: "#18243a",
    darkValue: "#f4f6fb",
    selector: "body",
    property: "color",
  },
  { value: "#294dc4", selector: "button", property: "background-color" },
  {
    value: "#f4f6fb",
    darkValue: "#18243a",
    selector: "body",
    property: "background-color",
  },
  {
    value: "#ffffff",
    darkValue: "#202e49",
    selector: "article",
    property: "background-color",
  },
] as const;

const font = {
  selector: "body",
  property: "font-family",
  value: "Arial, sans-serif",
};
const sizes = [
  { selector: "h1", property: "font-size", value: "32px" },
  { selector: "h2", property: "font-size", value: "24px" },
  { selector: "body", property: "font-size", value: "16px" },
] as const;

export function ProductDemo({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(false);
  const [selection, setSelection] = useState<Token>(colors[1]);
  const [copyResult, setCopyResult] = useState({ value: "", message: "" });
  const resolve = (token: Token) =>
    dark && token.darkValue ? token.darkValue : token.value;
  const { selector, property } = selection;
  const value = resolve(selection);
  const feedback = copyResult.value === value ? copyResult.message : "";
  const rule = `${selector} { ${property}: ${value}; }`;
  const css = [
    ":root {",
    ...colors
      .map(resolve)
      .map((hex) => `  --observed-color-${hex.slice(1)}: ${hex};`),
    "}",
    "",
  ].join("\n");

  function inspect(next: Token) {
    setSelection(next);
    setCopyResult({ value: "", message: "" });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyResult({ value, message: "Copied" });
    } catch {
      setCopyResult({ value, message: "Select the value to copy it manually" });
    }
  }

  return (
    <>
      <section className="hero" aria-labelledby="headline">
        {children}
        <Spectrum
          font={font}
          color={colors[1]}
          size={sizes[2]}
          inspect={inspect}
        />
      </section>
      <section
        id="sample"
        aria-labelledby="report-title"
        className="report"
        data-dark={dark}
      >
        <div className="report-bar">
          <Globe />
          <span>stylenome.test</span>
          <h2 id="report-title">Sample report</h2>
          <Button
            variant="outline"
            size="sm"
            className="scheme"
            aria-label="Dark sample palette"
            aria-pressed={dark}
            title={dark ? "Show light palette" : "Show dark palette"}
            onClick={() => {
              setDark(!dark);
              setCopyResult({ value: "", message: "" });
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
          <a
            title="Download color variables"
            download="stylenome-palette.css"
            href={"data:text/css;charset=utf-8," + encodeURIComponent(css)}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download /> Export CSS
          </a>
        </div>
        <div className="report-body">
          <div>
            <h3>
              <Palette />
              Color palette
            </h3>
            <div className="palette">
              {colors.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  aria-pressed={selection === color}
                  onClick={() => inspect(color)}
                >
                  <span style={{ backgroundColor: resolve(color) }}>
                    {selection === color && <Check />}
                  </span>
                  {resolve(color).toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3>
              <Type />
              Typography
            </h3>
            <div className="typography">
              <button
                type="button"
                className="family"
                aria-pressed={property === "font-family"}
                onClick={() => inspect(font)}
              >
                <span>Aa</span>
                <span>
                  Arial<small>Sans-serif</small>
                </span>
              </button>
              <div className="sizes">
                {sizes.map((size) => (
                  <button
                    key={size.value}
                    type="button"
                    aria-pressed={value === size.value}
                    onClick={() => inspect(size)}
                  >
                    {size.selector}
                    <code>{size.value}</code>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="source">
          <CodeXml />
          <span>Source</span>
          <code aria-live="polite">
            <span key={rule}>{rule}</span>
          </code>
          <span role="status">{feedback}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={copy}
            aria-label="Copy value"
          >
            {feedback === "Copied" ? <Check /> : <Copy />} Copy value
          </Button>
        </div>
      </section>
    </>
  );
}
