"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiRequestError,
  maxSitePages,
  type LibraryItem,
} from "@stylenome/api-client";
import { useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { ScanWorkspace } from "../scan/workspace";
import { explain } from "../account";
import { Button, buttonVariants } from "../ui/button";
import { Select } from "../ui/select";
import { useCardMenu } from "./card-menu";
import { Bookmarks } from "./bookmarks";
import { Mashup } from "./mashup";
import { useRequiredSession } from "./session";
import {
  date,
  DeleteButton,
  Helix,
  Palette,
  running,
  useRescan,
} from "./shared";

type Tab = "bookmarks" | "history" | "library" | "mashup";
const tabs: [Tab, string][] = [
  ["history", "Scan history"],
  ["library", "Library"],
  ["bookmarks", "Bookmarks"],
  ["mashup", "Mashup"],
];

export function Dashboard({ tab }: { tab: Tab }) {
  const session = useRequiredSession();
  const email = session.data?.email;
  const library = useQuery({
    queryKey: ["library"],
    queryFn: () => api.library(),
    enabled:
      tab !== "bookmarks" && Boolean(email) && !session.data?.fixtureOnly,
    refetchInterval: ({ state }) => (state.data?.some(running) ? 1500 : false),
  });

  if (email && session.data?.fixtureOnly) return <ScanWorkspace />;
  const error = session.error ?? library.error;
  if (error && !library.data) return <p role="alert">{explain(error)}</p>;
  if (!email || (tab !== "bookmarks" && !library.data))
    return (
      <p role="status">
        <Helix />
        Loading your designs
      </p>
    );

  return (
    <>
      <h1>Your designs</h1>
      {tab !== "bookmarks" && <NewScan />}
      <nav className="tabs" aria-label="Dashboard">
        {tabs.map(([key, label]) => (
          <a
            key={key}
            href={`/dashboard?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      {tab === "bookmarks" && <Bookmarks email={email} />}
      {tab === "history" && library.data && <History items={library.data} />}
      {tab === "library" && library.data && (
        <Saved items={library.data.filter((item) => item.saved)} />
      )}
      {tab === "mashup" && library.data && (
        // A design being rescanned still has its earlier result to combine.
        <Mashup items={library.data.filter((item) => item.link)} />
      )}
    </>
  );
}

function NewScan() {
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
    <form onSubmit={submit} className="scan-form site-form" noValidate>
      <label htmlFor="site">Website address</label>
      <div>
        <input
          id="site"
          type="url"
          inputMode="url"
          placeholder="example.com"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          aria-describedby="site-status"
          aria-invalid={scan.isError}
        />
        <Select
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
        <Button type="submit" aria-disabled={scan.isPending}>
          Scan website
        </Button>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={fullText}
          onChange={(event) => setFullText(event.target.checked)}
        />
        Also save all text from every page (takes longer)
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={motion}
          onChange={(event) => setMotion(event.target.checked)}
        />
        Also rebuild animations and interactions from the first page
      </label>
      <p id="site-status" role="status" data-failed={scan.isError}>
        {scan.error
          ? explain(scan.error)
          : pages === maxSitePages
            ? "Indexes up to 5,000 public pages in the background. You can leave after starting."
            : "Reads public pages from the sitemap and links, then writes the design file"}
      </p>
    </form>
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

function History({ items }: { items: LibraryItem[] }) {
  const remove = useDelete();
  const rescan = useRescan();
  const error = remove.error ?? rescan.error;
  const { openMenu, cardMenu } = useCardMenu();
  if (!items.length)
    return <p className="empty">Scan a website to start your history</p>;
  return (
    <>
      {error && <p role="alert">{explain(error)}</p>}
      <ul className="history">
        {items.map((item) => (
          <li key={item.id} onContextMenu={(event) => openMenu(event, item)}>
            <div>
              <a href={`/dashboard/${item.id}`}>{item.name}</a>
              <small data-failed={Boolean(item.failure)} role="status">
                {running(item) && <Helix />}
                {statusText(item)}
              </small>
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
                  aria-disabled={rescan.isPending}
                  onClick={() => {
                    if (!rescan.isPending) rescan.mutate(item.id);
                  }}
                >
                  Rescan
                </Button>
              )}
              <DeleteButton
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
  const [filter, setFilter] = useState("");
  const { openMenu, cardMenu } = useCardMenu();
  if (!items.length)
    return (
      <p className="empty">
        Open a finished scan and choose Save to library to keep it here
      </p>
    );
  const shown = items.filter((item) =>
    `${item.name} ${item.url ?? ""} ${item.font ?? ""}`
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <input
        className="filter"
        type="search"
        aria-label="Filter the library"
        placeholder="Filter by name or font"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {!shown.length && <p className="empty">Nothing matches</p>}
      <ul className="cards">
        {shown.map((item) => (
          <li key={item.id}>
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
      <a
        href="/dashboard?tab=mashup"
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        Combine designs
      </a>
      {cardMenu}
    </>
  );
}
