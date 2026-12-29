import type { LibraryDetail } from "@stylenome/api-client";
import { Download, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "../../ui/button";
import { ColorSwatch } from "../color-swatch";
import { callsTo, usageDays } from "../insights";
import { ownTheme, PagePreview, type PageTheme } from "../page-preview";
import { Pairs } from "../pairs";
import { plural, Stats } from "../shared";
import { Audit, Relationships } from "./audit";
import { DesignBrief } from "./brief";
import { Comparison } from "./compare";
import { ComponentComparison, DesignExports } from "./exports";
import { Schedule } from "./schedule";
import { Sharing } from "./sharing";
import { Themes } from "./themes";

const files = [
  "DESIGN.md",
  "CLAUDE.md",
  "AGENTS.md",
  "GUIDELINES.md",
  "DEVELOPER.md",
];

/** Follows the reader: the link of the section on screen is marked. */
function Sections({ links }: { links: (readonly [string, string])[] }) {
  const nav = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState(links[0]?.[0]);
  const jump = useRef<{ id: string; timer: number } | undefined>(undefined);
  const ids = links.map(([id]) => id).join(" ");

  function find() {
    const headings = ids
      .split(" ")
      .flatMap((id) => document.getElementById(id) ?? []);
    const passed = headings.filter(
      (heading) => heading.getBoundingClientRect().top < innerHeight * 0.35,
    );
    const atEnd =
      scrollY > 0 &&
      scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
    setCurrent((atEnd ? headings : passed).at(-1)?.id ?? headings[0]?.id);
  }

  // Keep the chosen section marked while smooth scrolling past other headings.
  function hold(id: string) {
    window.clearTimeout(jump.current?.timer);
    const timer = window.setTimeout(() => {
      jump.current = undefined;
      // The reader may have scrolled somewhere else on the way there.
      const top =
        document.getElementById(id)?.getBoundingClientRect().top ?? -1;
      if (top < 0 || top > innerHeight) find();
    }, 120);
    jump.current = { id, timer };
  }

  useEffect(() => {
    const follow = () => (jump.current ? hold(jump.current.id) : find());
    find();
    addEventListener("scroll", follow, { passive: true });
    return () => {
      removeEventListener("scroll", follow);
      window.clearTimeout(jump.current?.timer);
      jump.current = undefined;
    };
  }, [ids]);

  useLayoutEffect(() => {
    const bar = nav.current!;
    const link = bar.querySelector<HTMLElement>("[aria-current]");
    if (!link) return;
    const align = () => {
      const left = link.offsetLeft;
      const width = link.offsetWidth;
      bar.style.setProperty("--section-left", left + "px");
      bar.style.setProperty("--section-width", width + "px");
      // Keep visible targets under the pointer, even in the scrollable mobile bar.
      if (
        left < bar.scrollLeft ||
        left + width > bar.scrollLeft + bar.clientWidth
      )
        bar.scrollTo({ left: left + (width - bar.clientWidth) / 2 });
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(bar);
    for (const anchor of bar.children) observer.observe(anchor);
    return () => observer.disconnect();
  }, [current, ids]);
  return (
    <nav className="report-links" aria-label="Jump to section" ref={nav}>
      {links.map(([id, label]) => (
        <a
          key={id}
          href={"#" + id}
          aria-current={current === id ? "location" : undefined}
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            hold(id);
            setCurrent(id);
          }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

const motionLabels: Record<string, string> = {
  load: "On load",
  scroll: "On scroll",
  hover: "On hover",
  focus: "On focus",
  click: "On click",
};

function Preview({
  src,
  own,
  dark,
}: {
  src: string;
  own: PageTheme;
  dark: boolean;
}) {
  const [theme, setTheme] = useState(own);
  return (
    <section className="block" aria-labelledby="preview">
      <h2 id="preview">Live preview</h2>
      <p>
        A sample page built from this design. Hover, scroll and press things to
        judge it.
      </p>
      <PagePreview
        page={{ src: `${src}?theme=${own}` }}
        own={own}
        dark={dark}
        theme={theme}
        setTheme={setTheme}
      />
    </section>
  );
}

const sceneInputs = {
  time: "3D scene left alone",
  scroll: "3D scene while scrolling",
  pointer: "3D scene under the pointer",
  drag: "3D scene while dragging",
};
const sceneResults = {
  replays: "Replays correctly",
  differs: "Replay looks different",
  unsure: "Could not be compared",
  still: "No reaction",
};

function Motion({
  motion: { summary, experience, files },
}: {
  motion: NonNullable<LibraryDetail["motion"]>;
}) {
  const [shown, setShown] = useState<string>();
  const replays = files.filter(({ name }) => name.endsWith(".html"));
  const open = replays.find(({ name }) => name === shown);
  const tried = experience?.scene?.interactions ?? [];
  // These are measured while the page scrolls or follows the pointer.
  const linked = (
    [
      ["scrollLinked", "Scroll-linked"],
      ["pinned", "Pinned"],
      ["pointer", "Follows the pointer"],
    ] as const
  ).filter(([key]) => experience?.counts[key]);
  return (
    <section className="block" aria-labelledby="motion">
      <h2 id="motion">Motion</h2>
      {!summary ? (
        <p>The motion of this website could not be read</p>
      ) : (
        <>
          {experience && <p>{experience.character}</p>}
          {summary.scene && <p>{summary.scene.summary}</p>}
          {tried.length > 0 && (
            <dl className="facts">
              {tried.map(({ input, status }) => (
                <div key={input}>
                  <dt>{sceneInputs[input]}</dt>
                  <dd>{sceneResults[status]}</dd>
                </div>
              ))}
            </dl>
          )}
          <Stats
            label="Animations by trigger"
            items={[
              ...linked.map(([key, name]) => ({
                name,
                value: experience!.counts[key]!,
              })),
              ...Object.entries(summary.counts).map(([trigger, value]) => ({
                name: motionLabels[trigger] ?? trigger,
                value,
              })),
            ].filter(({ value }) => value > 0)}
          />
          {summary.libraries.length > 0 && (
            <p>Built with {summary.libraries.join(", ")}</p>
          )}
          <div className="row">
            {replays.map(({ name }) => (
              <Button
                key={name}
                size="sm"
                aria-expanded={shown === name}
                onClick={() => setShown(shown === name ? undefined : name)}
              >
                <Play />
                {shown === name ? "Hide" : "Preview"}{" "}
                {name === "scene.html" ? "3D scene" : "animations"}
              </Button>
            ))}
            {open && (
              <a
                href={open.url}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Open replay in new tab
              </a>
            )}
            {files.map(({ name, url }) => (
              <a
                key={name}
                href={`${url}?download`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Download /> {name}
              </a>
            ))}
          </div>
          {open && (
            <iframe
              key={open.name}
              className="motion-preview"
              title={
                open.name === "scene.html"
                  ? "Recorded 3D scene"
                  : "Reconstructed animations"
              }
              src={open.url}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
            />
          )}
          {experience && experience.moments.length > 0 && (
            <ul className="moments">
              {experience.moments.map(({ when, what, ref }) => (
                <li key={ref}>
                  <b>{when}</b> {what}
                </li>
              ))}
            </ul>
          )}
          <ul>
            {summary.notes.map((note) => (
              <li key={note}>
                <small>{note}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Colors({ item }: { item: LibraryDetail }) {
  // The same color can fill several roles, so it is shown once with all of them.
  const roles = new Map<string, string[]>();
  for (const { hex, role } of item.colors)
    if (role !== "other") roles.set(hex, [...(roles.get(hex) ?? []), role]);
  const others = [
    ...new Set(
      item.colors.filter(({ hex }) => !roles.has(hex)).map(({ hex }) => hex),
    ),
  ];
  return (
    <section className="block report-colors" aria-labelledby="colors">
      <h2 id="colors">Colors</h2>
      <ul className="role-swatches">
        {[...roles].map(([hex, names]) => (
          <li key={hex}>
            <ColorSwatch role={names[0]!} hex={hex} />
            <b>{names.join(", ")}</b>
            <code>{hex}</code>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <>
          <h3>Also used</h3>
          <div className="other-colors">
            {others.map((hex) => (
              <ColorSwatch key={hex} role="other" hex={hex} />
            ))}
          </div>
        </>
      )}
      <Pairs palette={[...roles.keys()]} />
    </section>
  );
}

function TypeScale({ item }: { item: LibraryDetail }) {
  const [sample, setSample] = useState("");
  const families = item.foundations?.families ?? [];
  const stack = (role: string) =>
    families.find((family) => family.role === role)?.stack;
  return (
    <section className="block" aria-labelledby="type">
      <h2 id="type">Type scale</h2>
      {families.length > 0 && (
        <ul className="families">
          {families.map(({ role, name, stack }) => (
            <li key={role + name}>
              <span style={{ fontFamily: stack }} aria-hidden>
                Aa
              </span>
              <b>{name}</b>
              <small>{role}</small>
            </li>
          ))}
        </ul>
      )}
      <input
        className="filter"
        aria-label="Sample text"
        placeholder="Type your own sample text"
        maxLength={80}
        value={sample}
        onChange={(event) => setSample(event.target.value)}
      />
      <ul className="specimens">
        {item.type.map(({ role, size, weight }) => (
          <li key={role}>
            <span
              style={{
                fontSize: Math.min(size, 56),
                fontWeight: weight,
                fontFamily:
                  (/^h\d|display|heading/i.test(role)
                    ? stack("heading")
                    : undefined) ?? stack("body"),
              }}
            >
              {sample || role}
            </span>
            <code>
              {sample && role + " · "}
              {size}px / {weight}
            </code>
          </li>
        ))}
      </ul>
      {families.length > 0 && (
        <p>A font that is not on this device is shown in its fallback</p>
      )}
    </section>
  );
}

function Foundations({
  foundations: { spacing, radii, shadows, breakpoints },
}: {
  foundations: NonNullable<LibraryDetail["foundations"]>;
}) {
  const widest = Math.max(...breakpoints);
  // The list also comes from another site, so an address is never applied.
  const safe = shadows.filter((shadow) => !/url\(/i.test(shadow)).slice(0, 6);
  return (
    <section className="block" aria-labelledby="layout">
      <h2 id="layout">Space and shape</h2>
      <div className="foundations">
        {spacing.length > 0 && (
          <div>
            <h3>Spacing</h3>
            <ul className="spaces">
              {spacing.map((size) => (
                <li key={size}>
                  <code>{size}px</code>
                  <i aria-hidden style={{ width: size }} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {radii.length > 0 && (
          <div>
            <h3>Corners</h3>
            <ul className="tiles">
              {radii.map((radius) => (
                <li key={radius}>
                  <i aria-hidden style={{ borderTopLeftRadius: radius }} />
                  <code>{radius >= 999 ? "Pill" : radius + "px"}</code>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h3>Shadows</h3>
          {safe.length ? (
            <ul className="tiles shadows">
              {safe.map((shadow, i) => (
                <li key={shadow}>
                  <i aria-hidden style={{ boxShadow: shadow }} />
                  <code title={shadow}>Level {i + 1}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p>None. This design stays flat</p>
          )}
        </div>
        {breakpoints.length > 0 && (
          <div>
            <h3>Breakpoints</h3>
            <ul className="meters">
              {breakpoints.map((width) => (
                <li key={width}>
                  <code>{width}px</code>
                  <i
                    aria-hidden
                    style={{ width: `${(100 * width) / widest}%` }}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

const fewPages = 8;

function PagePatterns({ item }: { item: LibraryDetail }) {
  const [all, setAll] = useState(false);
  const { pages, coverage } = item;
  return (
    <section className="block" aria-labelledby="pages">
      <h2 id="pages">Page patterns</h2>
      {!item.provenance && coverage && (
        <p>
          {coverage.scanned} pages read of {coverage.discovered} found
        </p>
      )}
      <ul className="page-maps">
        {(all ? pages : pages.slice(0, fewPages)).map(({ path, sections }) => (
          <li key={path}>
            <ol>
              {(sections.length ? sections : ["single view"]).map(
                (section, i) => (
                  <li key={i} data-section={section}>
                    {section}
                  </li>
                ),
              )}
            </ol>
            <code>{path}</code>
          </li>
        ))}
      </ul>
      {pages.length > fewPages && (
        <Button
          variant="outline"
          size="sm"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${pages.length} pages`}
        </Button>
      )}
      {!item.provenance && Boolean(coverage?.notes.length) && (
        <details className="mt-6">
          <summary>What this scan could not see</summary>
          <ul>
            {coverage!.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function Report({ item }: { item: LibraryDetail }) {
  const link = item.link!;
  const { stats, foundations } = item;
  const links = (
    [
      ["preview", "Preview", item.preview],
      ["use-title", "Use it", true],
      ["philosophy", "Principles", item.principles],
      ["brief", "Brief", item.brief],
      ["colors", "Colors", true],
      ["type", "Type", true],
      ["layout", "Space", foundations],
      [
        "relationships",
        "Layout",
        item.layout?.pairs.length ||
          item.layout?.grids.length ||
          item.layout?.proximity,
      ],
      ["variants", "Components", item.components],
      ["motion", "Motion", item.motion],
      ["themes", "Themes", item.themes],
      ["shots", "Screenshots", item.screenshots.length],
      ["pages", "Pages", item.pages.length],
      ["audit", "Accessibility", item.audit],
      ["schedule", "Repeat", item.kind === "scan"],
      ["compare", "Drift", item.kind === "scan"],
      ["origin", "Sources", item.provenance],
    ] as const
  )
    .filter(([, , shown]) => shown)
    .map(([id, label]) => [id, label] as const);
  return (
    <div className="design-report">
      {stats && (
        <Stats
          label="Design totals"
          items={[
            ...(item.kind === "scan"
              ? [
                  {
                    name: "Pages read",
                    value: stats.pages,
                    note: plural(stats.screenshots, "screenshot"),
                  },
                ]
              : []),
            { name: "Components measured", value: stats.components },
            {
              name: "Colors",
              value: item.palette.length,
              note: plural(stats.typeSteps, "type step"),
            },
            ...(stats.contrastChecked
              ? [
                  {
                    name: "Readable text pairs",
                    value: stats.contrastChecked - stats.contrastFailures,
                    note: `of ${stats.contrastChecked}`,
                  },
                ]
              : []),
            {
              name: "Agent calls",
              value: callsTo(item),
              note: `in ${usageDays} days`,
            },
          ]}
        />
      )}
      <Sections links={links} />
      {item.preview && (
        <Preview
          src={item.preview}
          own={ownTheme(
            item.colors.find(({ role }) => role === "background")?.hex,
          )}
          dark={/prefers-color-scheme: dark/.test(item.markdown ?? "")}
        />
      )}
      <div className="report-pair">
        <section className="block use" aria-labelledby="use-title">
          <h2 id="use-title">Use this design</h2>
          <div className="row">
            {files.map((file) => (
              <a
                key={file}
                href={`${link.replace(/DESIGN\.md$/, file)}?download`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Download /> {file}
              </a>
            ))}
            {item.content && (
              <a
                href={`${item.content}?download`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Download /> All website text
              </a>
            )}
          </div>
          <Sharing item={item} />
        </section>
        <DesignExports item={item} />
      </div>
      {item.principles && (
        <section className="block" aria-labelledby="philosophy">
          <h2 id="philosophy">Principles</h2>
          <div className="principles">
            {[...item.principles.design, ...item.principles.ux].map(
              ({ name, rule, evidence }) => (
                <article key={name}>
                  <h3>{name}</h3>
                  <p>{rule}</p>
                  <small>{evidence}</small>
                </article>
              ),
            )}
          </div>
        </section>
      )}
      {item.brief && <DesignBrief id={item.id} brief={item.brief} />}
      <Colors item={item} />
      <TypeScale item={item} />
      {foundations && <Foundations foundations={foundations} />}
      {item.layout && <Relationships layout={item.layout} />}
      <ComponentComparison item={item} />
      {item.motion && <Motion motion={item.motion} />}
      {item.themes && <Themes pages={item.themes.pages} />}
      {item.screenshots.length > 0 && (
        <section className="block" aria-labelledby="shots">
          <h2 id="shots">Screenshots</h2>
          <ul className="shots">
            {item.screenshots.map(({ url, path, width }) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  <img
                    src={url}
                    alt={`${path} at ${width} pixels wide`}
                    loading="lazy"
                  />
                  <small>
                    {path} · {width}px
                  </small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {item.pages.length > 0 && <PagePatterns item={item} />}
      {item.audit && <Audit audit={item.audit} />}
      {item.kind === "scan" && (
        <>
          <Schedule item={item} />
          <Comparison item={item} />
        </>
      )}
      {item.provenance && (
        <section className="block" aria-labelledby="origin">
          <h2 id="origin">Sources</h2>
          <dl className="facts">
            {Object.entries(item.provenance).map(([part, source]) => (
              <div key={part}>
                <dt>{part}</dt>
                <dd>{source}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <details className="block source-file">
        <summary>Read the whole design file</summary>
        <pre tabIndex={0}>{item.markdown}</pre>
      </details>
    </div>
  );
}
