"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { maxSitePages, type LibraryItem } from "@stylenome/api-client";
import {
  Check,
  Globe,
  Layers,
  Plug,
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
  type FormEvent,
} from "react";
import { api, siteAddress } from "../../lib/api";
import { explain, useRequiredSession, useSession } from "../account";
import { Button, buttonVariants } from "../ui/button";
import { Failure } from "../ui/failure";
import { lazyPart } from "../ui/lazy";
import { Select } from "../ui/select";
import { useCardMenu } from "./card-menu";
import { ColorSwatch } from "./color-swatch";
import { Bookmarks } from "./bookmarks";
import { DesignFace } from "./design-face";
import { Guides } from "./guides";
import { InkRibbon, type Preview } from "./ink-ribbon";
import { indexInks } from "./inks";
import { totals } from "./insights";
import { Pairs } from "./pairs";
import { useSelection } from "./mashup-selection";
import {
  date,
  DeleteButton,
  Helix,
  plural,
  running,
  Stats,
  statusText,
  useDelete,
  useRescan,
} from "./shared";

// Each is one tab, or the fixture build, so the others do not wait for them.
const Home = lazyPart(async () => (await import("./home")).Home);
const Agents = lazyPart(async () => (await import("./agents")).Agents);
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
  | "home"
  | "palettes"
  | "bookmarks"
  | "history"
  | "library"
  | "mashup"
  | "agents"
  | "guides";

type DesignListProps = {
  items: LibraryItem[];
  preview: Preview;
};

type FilterProps = {
  /** The designs using the picked color, when one is picked. */
  within: LibraryItem[] | undefined;
  onClear: () => void;
};

export function Dashboard({ tab, title }: { tab: Tab; title: string }) {
  const ribbon = useRef<Preview>(null);
  const preview: Preview = (id) => ribbon.current?.(id);
  const [ink, setInk] = useState<string>();
  const scan = useRef<OpenScan>(null);
  const session = useRequiredSession();
  const email = session.data?.email;
  const library = useQuery({
    queryKey: ["library"],
    queryFn: () => api.library(),
    enabled: Boolean(email) && !session.data?.fixtureOnly,
    refetchInterval: ({ state }) => (state.data?.some(running) ? 1500 : false),
  });

  // Guides hold no account data, so they open without waiting for any.
  if (tab === "guides")
    return (
      <>
        <div className="dashboard-heading workspace-heading">
          <div>
            <h1>{title}</h1>
            <p>Get the design, text or motion of a website</p>
          </div>
          {email && !session.data?.fixtureOnly && <NewScan ref={scan} />}
        </div>
        <Guides />
      </>
    );
  if (email && session.data?.fixtureOnly)
    return (
      <Suspense fallback={loadingDesigns}>
        <ScanWorkspace />
      </Suspense>
    );
  // Bookmarks only use the library to show what is scanned already.
  const error =
    session.error ?? (tab === "bookmarks" ? undefined : library.error);
  if (error && !library.data)
    return (
      <Failure title="Your designs did not load" text={explain(error)}>
        <Button
          onClick={() => void (session.error ? session : library).refetch()}
        >
          Try again
        </Button>
      </Failure>
    );
  if (!email || (tab !== "bookmarks" && !library.data)) return loadingDesigns;

  const items = library.data ?? [];
  const saved = items.filter((item) => item.saved);
  const listed =
    tab === "library"
      ? saved
      : tab === "history" || tab === "palettes"
        ? items
        : [];
  const inks = indexInks(listed);
  const picked = inks.find(({ hex }) => hex === ink);
  const filter = { within: picked?.designs, onClear: () => setInk(undefined) };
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
    agents: "Let coding tools read your designs over MCP",
  };
  return (
    <>
      <div className="dashboard-heading workspace-heading">
        <div>
          <h1>{title}</h1>
          <p>{description[tab]}</p>
        </div>
        <NewScan ref={scan} />
      </div>
      {inks.length > 1 && (
        <InkRibbon
          ref={ribbon}
          inks={inks}
          total={listed.length}
          picked={picked}
          onPick={setInk}
        />
      )}
      {(tab === "home" || tab === "agents") && (
        <Suspense fallback={loadingDesigns}>
          {tab === "home" ? <Home items={items} /> : <Agents items={items} />}
        </Suspense>
      )}
      {tab === "palettes" && (
        <Palettes items={picked?.designs ?? items} preview={preview} />
      )}
      {tab === "bookmarks" && (
        <Bookmarks
          email={email}
          items={items}
          onScan={(button, url) => scan.current?.(button, url)}
        />
      )}
      {tab === "history" && (
        <History items={items} preview={preview} {...filter} />
      )}
      {tab === "library" && (
        <Saved items={saved} preview={preview} {...filter} />
      )}
      {tab === "mashup" && library.data && (
        // A design being rescanned still has its earlier result to combine.
        <Suspense fallback={loadingDesigns}>
          <Mashup items={library.data.filter((item) => item.link)} />
        </Suspense>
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
      onPointerLeave={() => preview()}
      onBlur={() => preview()}
    >
      {designs.map((item) => (
        <li
          key={item.id}
          onPointerEnter={() => preview(item.id)}
          onFocus={() => preview(item.id)}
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
          <Pairs palette={item.palette} />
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
  const most = useSession().data?.maxPages ?? maxSitePages;
  const all = most >= maxSitePages;
  const [chosen, setPages] = useState<number>();
  const [text, setFullText] = useState<boolean>();
  // Smaller to start with where others wait in the same line.
  const pages = chosen ?? (all ? maxSitePages : 12);
  const fullText = text ?? all;
  const [motion, setMotion] = useState(true);
  const client = useQueryClient();
  const scan = useMutation({
    mutationFn: async () =>
      api.scanSite(siteAddress(url), pages, fullText, motion),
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
            variant="ghost"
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
              options={[maxSitePages, 1, 6, 12, 20, 30]
                .filter((count) => count <= most)
                .map((count) => ({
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

const measured = ({ kind, stats }: LibraryItem) =>
  [
    kind === "scan" && plural(stats!.pages, "page"),
    plural(stats!.components, "component"),
  ]
    .filter(Boolean)
    .join(" · ");

function useDesignList(
  items: LibraryItem[],
  { within, onClear }: FilterProps,
  history: boolean,
) {
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const shown = (within ?? items).filter((item) =>
    `${item.name} ${item.url ?? ""} ${item.font ?? ""}`
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const selection = useSelection(items, shown);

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
      {selection.toolbar()}
      {!history && shown.length > 0 && selection.count === 0 && (
        <a
          href="/dashboard?tab=mashup"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Layers aria-hidden />
          Combine designs
        </a>
      )}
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
          onClear();
          search.current?.focus();
        }}
      >
        Clear search
      </Button>
    </div>
  );
  return { shown, tools, selection, noResults };
}

function History({ items, preview, ...filter }: DesignListProps & FilterProps) {
  const remove = useDelete();
  const rescan = useRescan();
  const error = remove.error ?? rescan.error;
  const { shown, tools, selection, noResults } = useDesignList(
    items,
    filter,
    true,
  );
  const { openMenu, cardMenu, actionsFor } = useCardMenu();
  if (!items.length)
    return <p className="empty">Scan a website to start your history</p>;
  const scans = items.filter((item) => item.kind === "scan");
  const failed = scans.filter((item) => item.status === "failed").length;
  const sum = totals(items);
  return (
    <>
      {error && <p role="alert">{explain(error)}</p>}
      <Stats
        label="Scan totals"
        items={[
          {
            name: "Scans",
            value: scans.length,
            note: failed ? `${failed} failed` : "none failed",
          },
          { name: "In progress", value: items.filter(running).length },
          { name: "Pages read", value: sum.pages },
          { name: "Screenshots", value: sum.screenshots },
          { name: "Components measured", value: sum.components },
        ]}
      />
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
        onPointerLeave={() => preview()}
        onBlur={() => preview()}
      >
        {shown.map((item) => (
          <li
            key={item.id}
            onContextMenu={(event) => openMenu(event, item)}
            onPointerEnter={() => preview(item.id)}
            onFocus={() => preview(item.id)}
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
                  {item.stats && !item.failure && !running(item) && (
                    <span>{measured(item)}</span>
                  )}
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

function Saved({ items, preview, ...filter }: DesignListProps & FilterProps) {
  const { shown, tools, selection, noResults } = useDesignList(
    items,
    filter,
    false,
  );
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
        onPointerLeave={() => preview()}
        onBlur={() => preview()}
      >
        {shown.map((item) => (
          <li
            key={item.id}
            onPointerEnter={() => preview(item.id)}
            onFocus={() => preview(item.id)}
          >
            {selection.checkbox(item)}
            {actionsFor(item)}
            <a
              href={`/dashboard/${item.id}`}
              onContextMenu={(event) => openMenu(event, item)}
            >
              <DesignFace item={item} />
              <b>{item.name}</b>
              <small>
                {item.kind === "mashup" && "Mashup · "}
                {running(item) ? "Rescanning" : (item.font ?? "System font")}
              </small>
              {item.stats && (
                <small className="card-facts">
                  {item.kind === "scan"
                    ? plural(item.stats.pages, "page")
                    : plural(item.stats.components, "component")}
                  {item.share && (
                    <span>
                      <Plug aria-hidden /> Linked
                    </span>
                  )}
                </small>
              )}
            </a>
          </li>
        ))}
      </ul>
      {cardMenu}
    </>
  );
}
