"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiRequestError,
  maxSitePages,
  type LibraryItem,
} from "@stylenome/api-client";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { Suspense, useRef, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button, buttonVariants } from "../ui/button";
import { lazyPart } from "../ui/lazy";
import { Select } from "../ui/select";
import { useCardMenu } from "./card-menu";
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

export type Tab = "bookmarks" | "history" | "library" | "mashup";
export function Dashboard({ tab, title }: { tab: Tab; title: string }) {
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

  return (
    <>
      <div className="dashboard-heading">
        <h1>{title}</h1>
        <NewScan />
      </div>
      {tab === "bookmarks" && <Bookmarks email={email} />}
      {tab === "history" && library.data && <History items={library.data} />}
      {tab === "library" && library.data && (
        <Saved items={library.data.filter((item) => item.saved)} />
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

function NewScan() {
  const dialog = useRef<HTMLDialogElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState(false);
  const [url, setUrl] = useState("");
  const [pages, setPages] = useState(maxSitePages);
  const [fullText, setFullText] = useState(true);
  const [motion, setMotion] = useState(true);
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
    onSuccess: (item) => {
      window.location.assign(`/dashboard/${item.id}`);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!scan.isPending) scan.mutate();
  }

  return (
    <>
      <Button
        className="new-scan"
        aria-haspopup="dialog"
        onClick={(event) => {
          const trigger = event.currentTarget.getBoundingClientRect();
          setOpened(true);
          const form = dialog.current!;
          form.showModal();
          form.style.transformOrigin = `${trigger.left + trigger.width / 2 - form.offsetLeft}px ${trigger.top + trigger.height / 2 - form.offsetTop}px`;
          address.current?.focus();
        }}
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
  return { shown, tools, selection };
}
function History({ items }: { items: LibraryItem[] }) {
  const remove = useDelete();
  const rescan = useRescan();
  const error = remove.error ?? rescan.error;
  const { shown, tools, selection } = useDesignList(items, true);
  const { openMenu, cardMenu } = useCardMenu();
  if (!items.length)
    return <p className="empty">Scan a website to start your history</p>;
  return (
    <>
      {error && <p role="alert">{explain(error)}</p>}
      {tools}
      {!shown.length ? (
        <p className="empty">No matching designs</p>
      ) : (
        <div className="history-heading" aria-hidden>
          <span>Design</span>
          <span>Palette</span>
          <span>Created</span>
          <span>Actions</span>
        </div>
      )}
      <ul className="history">
        {shown.map((item) => (
          <li key={item.id} onContextMenu={(event) => openMenu(event, item)}>
            <div className="history-design">
              {selection.checkbox(item)}
              <div>
                <a href={`/dashboard/${item.id}`}>{item.name}</a>
                <small data-failed={Boolean(item.failure)} role="status">
                  {running(item) && <Helix />}
                  {statusText(item)}
                </small>
              </div>
            </div>
            <Palette colors={item.palette} />
            <time dateTime={item.createdAt}>
              {date.format(new Date(item.createdAt))}
            </time>
            <div className="row">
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

function Saved({ items }: { items: LibraryItem[] }) {
  const { shown, tools, selection } = useDesignList(items, false);
  const { openMenu, cardMenu } = useCardMenu();
  if (!items.length)
    return (
      <p className="empty">
        Open a finished scan and choose Save to library to keep it here
      </p>
    );
  return (
    <>
      {tools}
      {!shown.length && <p className="empty">No matching designs</p>}
      <ul className="cards">
        {shown.map((item) => (
          <li key={item.id}>
            {selection.checkbox(item)}
            <a
              href={`/dashboard/${item.id}`}
              onContextMenu={(event) => openMenu(event, item)}
            >
              {item.thumbnail ? (
                <img src={item.thumbnail} alt="" loading="lazy" />
              ) : (
                <span className="blank">
                  {item.kind === "mashup" ? "Mashup" : "No preview"}
                </span>
              )}
              <Palette colors={item.palette} />
              <b>{item.name}</b>
              <small>
                {running(item) ? "Rescanning" : (item.font ?? "System font")}
              </small>
            </a>
          </li>
        ))}
      </ul>
      {selection.count === 0 && (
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
