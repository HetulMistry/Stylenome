"use client";

import type { DesignSystem, Observation } from "@stylenome/api-client";
import {
  Check,
  CodeXml,
  Copy,
  Download,
  Globe,
  Palette,
  Type,
} from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../../lib/api";
import { Button, buttonVariants } from "../ui/button";

type Entry = DesignSystem["colors"][number] & { property?: string };

const colorLimit = 12;
const sizeLimit = 6;
const familyLimit = 3;

const times = (count: number) => (count === 1 ? "1 use" : `${count} uses`);
const familyName = (value: string) =>
  (value.split(",")[0] ?? value).trim().replace(/^["']|["']$/g, "");

export function ScanReport({
  id,
  system,
}: {
  id: string;
  system: DesignSystem;
}) {
  const { snapshot, colors, typography } = system;
  const evidence = useMemo(
    () =>
      new Map<string, Observation>(
        snapshot.observations.map((item) => [item.id, item]),
      ),
    [snapshot],
  );
  const families = typography
    .filter(({ property }) => property === "font-family")
    .slice(0, familyLimit);
  const sizes = typography
    .filter(({ property }) => property === "font-size")
    .slice(0, sizeLimit)
    .sort((a, b) => parseFloat(b.value) - parseFloat(a.value));
  const [selection, setSelection] = useState<Entry | undefined>(
    colors[0] ?? families[0],
  );
  const [feedback, setFeedback] = useState("");
  const source = selection && evidence.get(selection.evidenceIds[0] ?? "");

  function inspect(entry: Entry) {
    setSelection(entry);
    setFeedback("");
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Copied");
    } catch {
      setFeedback("Select the value to copy it manually");
    }
  }

  return (
    <section className="report" aria-labelledby="report-title">
      <div className="report-bar">
        <Globe />
        <h2 id="report-title" title={snapshot.metadata.title}>
          {new URL(snapshot.sourceUrl).hostname}
        </h2>
        <a
          href={api.artifactUrl(id, "json")}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Download /> JSON
        </a>
        <a
          href={api.artifactUrl(id, "css")}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Download /> CSS
        </a>
      </div>
      {/* The API serves this image, so Next.js image optimization does not apply. */}
      <img
        className="capture"
        src={api.artifactUrl(id, "png")}
        width={snapshot.viewport.width}
        height={snapshot.viewport.height}
        alt={`Screenshot of ${snapshot.metadata.title || snapshot.sourceUrl}`}
      />
      <div className="report-body">
        <div>
          <h3>
            <Palette />
            Colors
            <small>
              {colors.length > colorLimit
                ? `Top ${colorLimit} of ${colors.length}`
                : colors.length}
            </small>
          </h3>
          {colors.length === 0 && <p>No solid colors were found.</p>}
          <div className="palette">
            {colors.slice(0, colorLimit).map((color) => (
              <button
                key={color.value}
                type="button"
                aria-pressed={selection === color}
                onClick={() => inspect(color)}
              >
                <span style={{ backgroundColor: color.value }}>
                  {selection === color && <Check />}
                </span>
                {color.value.toUpperCase()}
                <small>{times(color.count)}</small>
              </button>
            ))}
          </div>
        </div>
        <div>
          <h3>
            <Type />
            Typography
          </h3>
          <div className="typography type-list">
            {[...families, ...sizes].map((entry) => (
              <button
                key={`${entry.property}:${entry.value}`}
                type="button"
                aria-pressed={selection === entry}
                onClick={() => inspect(entry)}
              >
                <span>
                  {entry.property === "font-family"
                    ? familyName(entry.value)
                    : entry.value}
                </span>
                <small>{times(entry.count)}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
      {selection && source && (
        <div className="source">
          <CodeXml />
          <span>First seen on</span>
          <code
            aria-live="polite"
            title={source.selector}
          >{`${source.tag} { ${source.property}: ${selection.value}; }`}</code>
          <span role="status">{feedback}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => copy(selection.value)}
          >
            {feedback === "Copied" ? <Check /> : <Copy />} Copy value
          </Button>
        </div>
      )}
    </section>
  );
}
