import type { LibraryItem } from "@stylenome/api-client";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  Link2,
  Plug,
  RefreshCw,
  ScanSearch,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "../ui/button";
import { ColorSwatch } from "./color-swatch";
import { DesignFace } from "./design-face";
import { activity, fonts, nextSteps, totals, type Moment } from "./insights";
import { ago, Helix, plural, running, Stats, statusText } from "./shared";
import { ToolRanking, UsageChart } from "./usage";

const spectrum = [
  "#3269f5",
  "#6844ee",
  "#a13eda",
  "#e83f90",
  "#fc6541",
  "#ffad28",
];

const shapes = ["wave", "soundwave", "heart"];

function PaletteRibbon({
  palette: ink,
  lifted,
  onLift,
}: {
  palette: string[];
  /** Position in the palette of the color to raise. */
  lifted: number | undefined;
  onLift: (index?: number) => void;
}) {
  const [shape, setShape] = useState(0);
  return (
    <button
      type="button"
      className="palette-ribbon"
      aria-label={`Change palette shape, currently ${shapes[shape]}`}
      title="Reshape the palette"
      onClick={() => setShape((current) => (current + 1) % shapes.length)}
      onPointerLeave={() => onLift()}
    >
      <svg viewBox="0 0 320 100" aria-hidden="true">
        {Array.from({ length: 56 }, (_, i) => {
          const t = i / 55;
          const phase = t * Math.PI * 2;
          const stop = (ink.length - 1) * t;
          const index = Math.floor(stop);
          const color = ink[index]!;
          const nearest = Math.round(stop);
          const fill = `color-mix(in srgb, ${color}, ${ink[index + 1] ?? color} ${(stop - index) * 100}%)`;
          let x = 22 + 276 * t;
          let y = 50 + 17 * Math.sin(phase);
          let height = 49 + 19 * Math.cos(phase * 2);
          let width = 10;
          if (shapes[shape] === "soundwave") {
            width = 4;
            y = 50;
            height =
              8 + 72 * Math.sin(phase / 2) * Math.abs(Math.cos(phase * 3));
          } else if (shapes[shape] === "heart") {
            width = 2;
            const distance = Math.abs(2 * t - 1);
            const top = 32 - 22 * Math.sqrt(1 - (2 * distance - 1) ** 2);
            const bottom = 92 - 56 * distance;
            x = 108 + 104 * t;
            y = (top + bottom) / 2;
            height = bottom - top;
          }
          if (lifted === nearest) y -= 9;
          return (
            <rect
              key={i}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") onLift(nearest);
              }}
              x="155"
              y="25"
              width="10"
              height="50"
              rx="3"
              style={{
                fill:
                  lifted === undefined || lifted === nearest
                    ? fill
                    : `color-mix(in srgb, ${fill} 35%, var(--color-subtle))`,
                translate: `${x - 160}px ${y - 50}px`,
                rotate: `${shape === 0 ? 30 * Math.cos(phase) : 0}deg`,
                scale: `${width / 10} ${height / 50}`,
                transitionDelay: `${i * 2}ms`,
              }}
            />
          );
        })}
      </svg>
    </button>
  );
}

function HomePalette({
  items,
  preview,
}: {
  items: LibraryItem[];
  /** Colors the ribbon borrows while another design is pointed at. */
  preview: string[] | undefined;
}) {
  const designs = items.filter((item) => item.palette.length);
  const choices = designs.length
    ? designs
    : [
        { id: "spectrum", name: "Stylenome", palette: spectrum },
        {
          id: "fixture",
          name: "Fixture Studio",
          palette: ["#18243a", "#294dc4", "#f4f6fb", "#ffffff"],
        },
      ];
  const [selected, setSelected] = useState<string>();
  const [lifted, setLifted] = useState<number>();
  const index = Math.max(
    0,
    choices.findIndex((item) => item.id === selected),
  );
  const design = choices[index]!;
  const colors = design.palette.slice(0, 6);
  function step(direction: number) {
    setLifted(undefined);
    setSelected(
      choices[(index + direction + choices.length) % choices.length]!.id,
    );
  }
  return (
    <section className="home-palette" aria-label="Palette preview">
      <PaletteRibbon
        palette={preview?.length ? preview.slice(0, 6) : colors}
        lifted={preview?.length ? undefined : lifted}
        onLift={setLifted}
      />
      <div>
        <div className="palette-controls">
          <div aria-live="polite">
            <p>
              {designs.length ? "Design palette" : "Sample palette"} ·{" "}
              {index + 1} of {choices.length}
            </p>
            <h2>{design.name}</h2>
          </div>
          {choices.length > 1 && (
            <>
              <Button
                size="sm"
                variant="outline"
                aria-label="Previous palette"
                onClick={() => step(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-label="Next palette"
                onClick={() => step(1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
        <div className="palette-chips">
          {colors.map((hex, i) => (
            <div
              key={hex}
              data-lifted={lifted === i}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setLifted(i);
              }}
              onPointerLeave={() => setLifted(undefined)}
              onFocus={() => setLifted(i)}
              onBlur={() => setLifted(undefined)}
            >
              <ColorSwatch role={design.name} hex={hex} />
              <code>{hex}</code>
            </div>
          ))}
        </div>
        <p>
          Select a color to copy
          {designs.length > 0 && (
            <a href={"/dashboard/" + design.id}>Open report</a>
          )}
        </p>
      </div>
    </section>
  );
}

const momentIcons: Record<Moment["kind"], typeof Check> = {
  scanned: ScanSearch,
  rescanned: RefreshCw,
  mixed: Layers,
  shared: Link2,
  used: Plug,
  failed: TriangleAlert,
};

function Activity({ items }: { items: LibraryItem[] }) {
  return (
    <section className="panel" aria-labelledby="activity-title">
      <h2 id="activity-title">Activity</h2>
      <ol className="timeline">
        {activity(items).map(({ kind, id, name, text, at }) => {
          const Icon = momentIcons[kind];
          return (
            <li key={kind + id} data-kind={kind}>
              <Icon aria-hidden />
              <p>
                <a href={"/dashboard/" + id}>{name}</a> {text}
              </p>
              <time dateTime={at}>{ago(at)}</time>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function NextSteps({ items }: { items: LibraryItem[] }) {
  const steps = nextSteps(items);
  return (
    <section className="panel next-steps" aria-labelledby="next-title">
      <h2 id="next-title">Worth doing next</h2>
      {steps.length ? (
        <ul>
          {steps.map(({ title, detail, href }) => (
            <li key={title}>
              <a href={href}>
                <span>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                </span>
                <ArrowRight aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p>Every design is scanned, saved and connected</p>
      )}
    </section>
  );
}

function Contrast({ items }: { items: LibraryItem[] }) {
  // At most five, so the panel stays as tall as its neighbors.
  const checked = items
    .filter((item) => item.kind === "scan" && item.stats?.contrastChecked)
    .slice(0, 5);
  if (!checked.length) return null;
  return (
    <section className="panel" aria-labelledby="contrast-title">
      <h2 id="contrast-title">Readable text</h2>
      <p>Text and background pairs that meet AA contrast</p>
      <ul className="meters">
        {checked.map(({ id, name, stats }) => {
          const { contrastChecked, contrastFailures } = stats!;
          const passed = contrastChecked - contrastFailures;
          return (
            <li key={id}>
              <a href={"/dashboard/" + id}>{name}</a>
              <span>
                {passed} of {contrastChecked}
              </span>
              <i
                aria-hidden
                style={{ width: `${(100 * passed) / contrastChecked}%` }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Typefaces({ items }: { items: LibraryItem[] }) {
  const found = fonts(items).slice(0, 5);
  if (!found.length) return null;
  return (
    <section className="panel" aria-labelledby="fonts-title">
      <h2 id="fonts-title">Typefaces found</h2>
      <p>The main family of each design</p>
      <ul className="font-list">
        {found.map(([name, count]) => (
          <li key={name}>
            <span>{name}</span>
            <small>{plural(count, "design")}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Home({ items }: { items: LibraryItem[] }) {
  const [pointed, setPointed] = useState<LibraryItem>();
  const ready = items.find((item) => item.kind === "scan" && item.link);
  const current = ready ?? items.find(running);
  const saved = items.some((item) => item.saved);
  const mixed = items.some((item) => item.kind === "mashup" && item.link);
  const sum = totals(items);
  const finished = items.some((item) => item.link);
  return (
    <>
      {finished && (
        <Stats
          label="Library totals"
          items={[
            {
              name: "Designs",
              value: items.length,
              note: plural(sum.mashups, "mashup"),
            },
            {
              name: "Pages read",
              value: sum.pages,
              note: plural(sum.screenshots, "screenshot"),
            },
            { name: "Components measured", value: sum.components },
            {
              name: "Colors",
              value: sum.colors,
              note: plural(fonts(items).length, "typeface"),
            },
            { name: "Animations rebuilt", value: sum.motions },
          ]}
        />
      )}
      <div className="home-row">
        <HomePalette items={items} preview={pointed?.palette} />
        {finished && <NextSteps items={items} />}
      </div>
      {(!ready || !saved || !mixed) && (
        <details className="first-design" open={!saved}>
          <summary>
            <span>Getting started</span>
            <small>{[ready, saved, mixed].filter(Boolean).length} of 3</small>
          </summary>
          <ol>
            <li>
              <span>{ready ? <Check aria-label="Done" /> : "1"}</span>
              <div>
                <strong>Scan a website</strong>
                <p>Choose a page to extract its colors, type and motion.</p>
              </div>
              {current ? (
                <a href={"/dashboard/" + current.id}>
                  {ready ? "View report" : "View progress"}
                </a>
              ) : (
                <a href="/#sample">View sample report</a>
              )}
            </li>
            <li>
              <span>{saved ? <Check aria-label="Done" /> : "2"}</span>
              <div>
                <strong>Keep a design</strong>
                <p>Choose Save to library in a finished report.</p>
              </div>
              {saved ? (
                <a href="/dashboard?tab=library">Open library</a>
              ) : ready ? (
                <a href={"/dashboard/" + ready.id}>Open report</a>
              ) : (
                <a href="/dashboard?tab=guides&guide=extract-design-tokens">
                  Read guide
                </a>
              )}
            </li>
            <li>
              <span>{mixed ? <Check aria-label="Done" /> : "3"}</span>
              <div>
                <strong>Make a mashup</strong>
                <p>
                  Combine the palette of one design with the type of another.
                </p>
              </div>
              {items.filter((item) => item.link).length >= 2 ? (
                <a href="/dashboard?tab=mashup">Open Mashup</a>
              ) : (
                ready && <a href="/dashboard?tab=bookmarks">Plan next scan</a>
              )}
            </li>
          </ol>
        </details>
      )}
      {finished && (
        <section className="panel agent-panel" aria-labelledby="agents-title">
          <UsageChart
            items={items}
            title={<h2 id="agents-title">Agent activity</h2>}
          />
          <div>
            <ToolRanking items={items} limit={5} />
            <a
              href="/dashboard?tab=agents"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Plug aria-hidden /> Connect a coding tool
            </a>
          </div>
        </section>
      )}
      {items.length > 0 && (
        <section className="recent-designs">
          <div>
            <h2>Recent designs</h2>
            <a href="/dashboard?tab=history">All scan history</a>
          </div>
          <ul
            className="cards"
            onPointerLeave={() => setPointed(undefined)}
            onBlur={() => setPointed(undefined)}
          >
            {items.slice(0, 4).map((item) => (
              <li
                key={item.id}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setPointed(item);
                }}
                onFocus={() => setPointed(item)}
              >
                <a href={"/dashboard/" + item.id}>
                  <DesignFace item={item} />
                  <b>{item.name}</b>
                  <small data-failed={Boolean(item.failure)}>
                    {running(item) && <Helix />}
                    {item.kind === "mashup" && "Mashup · "}
                    {item.status === "completed" && !item.failure
                      ? (item.font ?? "System font")
                      : statusText(item)}
                  </small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {finished && (
        <div className="panel-grid">
          <Activity items={items} />
          <Contrast items={items} />
          <Typefaces items={items} />
        </div>
      )}
    </>
  );
}
