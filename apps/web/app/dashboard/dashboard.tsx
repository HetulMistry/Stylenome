"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiRequestError,
  maxSitePages,
  type LibraryItem,
} from "@stylenome/api-client";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Globe,
  Layers,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  Suspense,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type CSSProperties,
  type FormEvent,
} from "react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button, buttonVariants } from "../ui/button";
import { lazyPart } from "../ui/lazy";
import { Select } from "../ui/select";
import { useCardMenu } from "./card-menu";
import { ColorSwatch } from "./color-swatch";
import { Bookmarks } from "./bookmarks";
import { useWebsiteSelection } from "./mashup-selection";
import { useRequiredSession } from "./session";
import {
  date,
  DeleteButton,
  Helix,
  Palette,
  running,
  useRescan,
} from "./shared";

// Neither is part of the usual dashboard: one is a tab, one the fixture build.
const Mashup = lazyPart(async () => (await import("./mashup")).Mashup);
const ScanWorkspace = lazyPart(
  async () => (await import("../scan/workspace")).ScanWorkspace,
);
const loadingDesigns = (
  <p role="status">
    <Helix />
    Loading your designs
  </p>
);

export type Tab =
  "home" | "palettes" | "bookmarks" | "history" | "library" | "mashup";

const spectrum = [
  "#3269f5",
  "#6844ee",
  "#a13eda",
  "#e83f90",
  "#fc6541",
  "#ffad28",
];

type Preview = (palette: string[]) => void;

const shapes = ["wave", "soundwave", "heart"];

function PaletteRibbon({
  ref,
  palette = spectrum,
}: {
  ref?: Ref<Preview>;
  palette?: string[];
}) {
  const [preview, setPreview] = useState<string[]>();
  const ink = preview ?? palette;
  const [shape, setShape] = useState(0);
  useImperativeHandle(
    ref,
    () => (colors) => setPreview(colors.length ? colors : undefined),
    [],
  );
  return (
    <button
      type="button"
      className="palette-ribbon"
      aria-label={`Change palette shape, currently ${shapes[shape]}`}
      title="Reshape the palette"
      onClick={() => setShape((current) => (current + 1) % shapes.length)}
    >
      <svg viewBox="0 0 320 100" aria-hidden="true">
        {Array.from({ length: 56 }, (_, i) => {
          const t = i / 55;
          const phase = t * Math.PI * 2;
          const stop = (ink.length - 1) * t;
          const index = Math.floor(stop);
          const color = ink[index]!;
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
          return (
            <rect
              key={i}
              x="155"
              y="25"
              width="10"
              height="50"
              rx="3"
              fill={`color-mix(in srgb, ${color}, ${ink[index + 1] ?? color} ${(stop - index) * 100}%)`}
              style={{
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

type DesignListProps = {
  items: LibraryItem[];
  preview: Preview;
};

export function Dashboard({ tab, title }: { tab: Tab; title: string }) {
  const ribbon = useRef<Preview>(null);
  const preview: Preview = (colors) => ribbon.current?.(colors);
  const scan = useRef<OpenScan>(null);
  const session = useRequiredSession();
  const email = session.data?.email;
  const library = useQuery({
    queryKey: ["library"],
    queryFn: () => api.library(),
    enabled:
      tab !== "bookmarks" && Boolean(email) && !session.data?.fixtureOnly,
    refetchInterval: ({ state }) => (state.data?.some(running) ? 1500 : false),
  });

  if (email && session.data?.fixtureOnly)
    return (
      <Suspense fallback={loadingDesigns}>
        <ScanWorkspace />
      </Suspense>
    );
  const error = session.error ?? library.error;
  if (error && !library.data) return <p role="alert">{explain(error)}</p>;
  if (!email || (tab !== "bookmarks" && !library.data)) return loadingDesigns;

  const items = library.data ?? [];
  const saved = items.filter((item) => item.saved);
  const scans = items.filter((item) => item.kind === "scan").length;
  const description = {
    home: items.length
      ? "Continue a design or start a new scan"
      : "Turn your first scan into a reusable design",
    palettes: "Select a color to copy its hex value",
    history: `${scans} website scan${scans === 1 ? "" : "s"} · ${items.length - scans} mashup${items.length - scans === 1 ? "" : "s"}`,
    library: `${saved.length} saved design${saved.length === 1 ? "" : "s"}`,
    bookmarks: "Pages to explore on your next scan",
    mashup: "Mix colors, type and motion from your designs",
  };
  return (
    <>
      <div className="dashboard-heading workspace-heading">
        <div>
          <h1>{title}</h1>
          <p>{description[tab]}</p>
        </div>
        {tab !== "home" && (
          <PaletteRibbon
            ref={ribbon}
            palette={
              items.find((item) => item.palette.length)?.palette ?? spectrum
            }
          />
        )}
        <NewScan ref={scan} />
      </div>
      {tab === "home" && <Home items={items} />}
      {tab === "palettes" && <Palettes items={items} preview={preview} />}
      {tab === "bookmarks" && (
        <Bookmarks
          email={email}
          onScan={(button, url) => scan.current?.(button, url)}
        />
      )}
      {tab === "history" && <History items={items} preview={preview} />}
      {tab === "library" && <Saved items={saved} preview={preview} />}
      {tab === "mashup" && library.data && (
        // A design being rescanned still has its earlier result to combine.
        <Suspense fallback={loadingDesigns}>
          <Mashup items={library.data.filter((item) => item.link)} />
        </Suspense>
      )}
    </>
  );
}

function HomePalette({ items }: { items: LibraryItem[] }) {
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
  const index = Math.max(
    0,
    choices.findIndex((item) => item.id === selected),
  );
  const design = choices[index]!;
  const colors = design.palette.slice(0, 6);
  function step(direction: number) {
    setSelected(
      choices[(index + direction + choices.length) % choices.length]!.id,
    );
  }
  return (
    <section className="home-palette" aria-label="Palette preview">
      <PaletteRibbon palette={colors} />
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
          {colors.map((hex) => (
            <div key={hex}>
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

function Home({ items }: { items: LibraryItem[] }) {
  const ready = items.find((item) => item.kind === "scan" && item.link);
  const current = ready ?? items.find(running);
  const saved = items.some((item) => item.saved);
  const mixed = items.some((item) => item.kind === "mashup" && item.link);
  return (
    <>
      <HomePalette items={items} />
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
                <a href="/guides/extract-design-tokens/">Read guide</a>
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
      {items.length > 0 && (
        <section className="recent-designs">
          <h2>Recent designs</h2>
          {items.slice(0, 5).map((item) => (
            <a key={item.id} href={"/dashboard/" + item.id}>
              <strong>{item.name}</strong>
              <Palette colors={item.palette} />
              <small>{statusText(item)}</small>
            </a>
          ))}
          <a href="/dashboard?tab=history">All scan history</a>
        </section>
      )}
    </>
  );
}

function Palettes({ items, preview }: DesignListProps) {
  const designs = items.filter((item) => item.palette.length);
  if (!designs.length)
    return (
      <p className="empty">
        Colors from finished designs will appear here. Start with a new scan.
      </p>
    );
  return (
    <ul
      className="palette-index"
      onPointerLeave={() => preview([])}
      onBlur={() => preview([])}
    >
      {designs.map((item) => (
        <li
          key={item.id}
          onPointerEnter={() => preview(item.palette)}
          onFocus={() => preview(item.palette)}
        >
          <a href={"/dashboard/" + item.id}>{item.name}</a>
          <div>
            {item.palette.map((hex) => (
              <div key={hex}>
                <ColorSwatch hex={hex} role={item.name} />
                <code>{hex}</code>
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

type OpenScan = (button: HTMLButtonElement, url?: string) => void;

function NewScan({ ref }: { ref: Ref<OpenScan> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState(false);
  const [url, setUrl] = useState("");
  const [pages, setPages] = useState(maxSitePages);
  const [fullText, setFullText] = useState(true);
  const [motion, setMotion] = useState(true);
  const client = useQueryClient();
  const scan = useMutation({
    mutationFn: () => {
      const value = url.trim();
      const target = /^https?:\/\//i.test(value) ? value : `https://${value}`;
      if (!value || !URL.canParse(target))
        throw new ApiRequestError(
          {
            code: "INVALID_URL",
            message: "Enter a website address, such as example.com",
            requestId: "",
          },
          400,
        );
      return api.scanSite(target, pages, fullText, motion);
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["library"] });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (scan.isPending) return;
    // Callbacks passed here are skipped if the visitor has left this tab.
    scan.mutate(undefined, {
      onSuccess: (item) => window.location.assign(`/dashboard/${item.id}`),
    });
  }

  const open: OpenScan = (button, bookmark) => {
    const trigger = button.getBoundingClientRect();
    if (bookmark) setUrl(bookmark);
    if (scan.isError) scan.reset();
    setOpened(true);
    const form = dialog.current!;
    form.showModal();
    form.style.transformOrigin = `${trigger.left + trigger.width / 2 - form.offsetLeft}px ${trigger.top + trigger.height / 2 - form.offsetTop}px`;
    address.current?.focus();
  };
  useImperativeHandle(ref, () => open);

  return (
    <>
      <Button
        className="new-scan"
        aria-haspopup="dialog"
        onClick={(event) => open(event.currentTarget)}
      >
        <Plus aria-hidden />
        New scan
      </Button>
      <dialog
        ref={dialog}
        className="scan-dialog"
        aria-labelledby="scan-heading"
      >
        <div className="dashboard-heading">
          <h2 id="scan-heading">Scan a website</h2>
          <Button
            variant="outline"
            size="sm"
            aria-label="Close scan form"
            onClick={() => dialog.current?.close()}
          >
            <X aria-hidden />
          </Button>
        </div>
        <form onSubmit={submit} className="scan-form site-form" noValidate>
          <label htmlFor="site">Website address</label>
          <div>
            <input
              id="site"
              ref={address}
              type="url"
              inputMode="url"
              placeholder="example.com"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              aria-describedby="site-status"
              aria-invalid={scan.isError}
            />
            <Select
              idle={!opened}
              id="pages"
              label="Pages to read"
              value={pages}
              onChange={setPages}
              options={[maxSitePages, 1, 6, 12, 20, 30].map((count) => ({
                value: count,
                label:
                  count === maxSitePages
                    ? "All pages"
                    : count === 1
                      ? "1 page"
                      : `Up to ${count} pages`,
              }))}
            />
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={fullText}
              onChange={(event) => setFullText(event.target.checked)}
            />
            Save the full text of each page
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={motion}
              onChange={(event) => setMotion(event.target.checked)}
            />
            Rebuild animations and interactions on the first page
          </label>
          <p id="site-status" role="status" data-failed={scan.isError}>
            {scan.error
              ? explain(scan.error)
              : pages === maxSitePages
                ? "Indexes up to 5,000 public pages in the background."
                : "Reads public pages from the sitemap and links, then writes the design file."}
          </p>
          <Button
            type="submit"
            aria-disabled={scan.isPending}
            aria-busy={scan.isPending}
          >
            {scan.isPending ? "Starting scan…" : "Scan website"}
          </Button>
        </form>
      </dialog>
    </>
  );
}

function useDelete() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteItem(id),
    onSettled: () => client.invalidateQueries({ queryKey: ["library"] }),
  });
}

function statusText({ status, progress, failure }: LibraryItem) {
  if (status === "failed") return failure ?? "Failed";
  if (status === "queued") return "Waiting to start";
  if (status === "completed") return failure ?? "Ready";
  if (!progress) return "Starting";
  return progress.scanned
    ? `${progress.step} (${progress.scanned} indexed)`
    : progress.step;
}

function useDesignList(items: LibraryItem[], history: boolean) {
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const shown = items.filter((item) =>
    `${item.name} ${item.url ?? ""} ${item.font ?? ""}`
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const selection = useWebsiteSelection(items, shown);

  const tools = (
    <div className="design-tools">
      <label className="design-filter">
        <Search aria-hidden />
        <input
          ref={search}
          type="search"
          className="filter"
          aria-label={history ? "Filter scan history" : "Filter the library"}
          placeholder={
            history ? "Search scans and mashups" : "Search by name or font"
          }
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </label>
      {selection.actions}
    </div>
  );
  const noResults = !shown.length && (
    <div className="empty" role="status">
      No matching designs
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setFilter("");
          search.current?.focus();
        }}
      >
        Clear search
      </Button>
    </div>
  );
  return { shown, tools, selection, noResults };
}
function History({ items, preview }: DesignListProps) {
  const remove = useDelete();
  const rescan = useRescan();
  const error = remove.error ?? rescan.error;
  const { shown, tools, selection, noResults } = useDesignList(items, true);
  const { openMenu, cardMenu, actionsFor } = useCardMenu();
  if (!items.length)
    return <p className="empty">Scan a website to start your history</p>;
  return (
    <>
      {error && <p role="alert">{explain(error)}</p>}
      {tools}
      {noResults || (
        <div className="history-heading" aria-hidden>
          <span>Design</span>
          <span>Palette</span>
          <span>Created</span>
          <span>Actions</span>
        </div>
      )}
      <ul
        className="history"
        onPointerLeave={() => preview([])}
        onBlur={() => preview([])}
      >
        {shown.map((item) => (
          <li
            key={item.id}
            onContextMenu={(event) => openMenu(event, item)}
            onPointerEnter={() => preview(item.palette)}
            onFocus={() => preview(item.palette)}
          >
            <div className="history-design">
              {selection.checkbox(item)}
              <span className="design-thumb" aria-hidden>
                {item.thumbnail ? (
                  <img loading="lazy" src={item.thumbnail} alt="" />
                ) : item.kind === "mashup" ? (
                  <Layers />
                ) : (
                  <Globe />
                )}
              </span>
              <div>
                <a href={`/dashboard/${item.id}`}>{item.name}</a>
                <small data-failed={Boolean(item.failure)} role="status">
                  {running(item) ? (
                    <Helix />
                  ) : (
                    item.status === "completed" &&
                    !item.failure && <Check aria-hidden />
                  )}
                  {statusText(item)}
                </small>
              </div>
            </div>
            <div className="history-colors">
              {item.palette.slice(0, 6).map((hex) => (
                <ColorSwatch key={hex} hex={hex} role={item.name} />
              ))}
            </div>
            <time dateTime={item.createdAt}>
              {date.format(new Date(item.createdAt))}
            </time>
            <div className="row">
              {actionsFor(item)}
              {item.url && !running(item) && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Rescan ${item.name}`}
                  title="Rescan website"
                  aria-disabled={rescan.isPending}
                  onClick={() => {
                    if (!rescan.isPending) rescan.mutate(item.id);
                  }}
                >
                  <RefreshCw aria-hidden />
                </Button>
              )}
              <DeleteButton
                compact
                name={item.name}
                pending={remove.isPending}
                onDelete={() => remove.mutate(item.id)}
              />
            </div>
          </li>
        ))}
      </ul>
      {cardMenu}
    </>
  );
}

function Saved({ items, preview }: DesignListProps) {
  const { shown, tools, selection, noResults } = useDesignList(items, false);
  const { openMenu, cardMenu, actionsFor } = useCardMenu();
  if (!items.length)
    return (
      <p className="empty">
        Open a finished scan and choose Save to library to keep it here
      </p>
    );
  return (
    <>
      {tools}
      {noResults}
      <ul
        className="cards"
        onPointerLeave={() => preview([])}
        onBlur={() => preview([])}
      >
        {shown.map((item) => (
          <li
            key={item.id}
            onPointerEnter={() => preview(item.palette)}
            onFocus={() => preview(item.palette)}
          >
            {selection.checkbox(item)}
            {actionsFor(item)}
            <a
              href={`/dashboard/${item.id}`}
              onContextMenu={(event) => openMenu(event, item)}
            >
              {item.thumbnail ? (
                <img src={item.thumbnail} alt="" loading="lazy" />
              ) : item.palette.length ? (
                <span className="palette-print" aria-hidden>
                  {item.palette.slice(0, 6).map((color, i, colors) => (
                    <span
                      key={i}
                      style={
                        {
                          backgroundColor: color,
                          "--layer": (colors.length - 1) / 2 - i,
                        } as CSSProperties
                      }
                    />
                  ))}
                </span>
              ) : (
                <span className="blank">
                  {item.kind === "mashup" ? "Mashup" : "No preview"}
                </span>
              )}
              <Palette colors={item.palette} />
              <b>{item.name}</b>
              <small>
                {item.kind === "mashup" && "Mashup · "}
                {running(item) ? "Rescanning" : (item.font ?? "System font")}
              </small>
            </a>
          </li>
        ))}
      </ul>
      {shown.length > 0 && selection.count === 0 && (
        <a
          href="/dashboard?tab=mashup"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Combine designs
        </a>
      )}
      {cardMenu}
    </>
  );
}
