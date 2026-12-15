"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, type LibraryItem } from "@stylenome/api-client";
import Link from "next/link";
import { useRef, useState, type FormEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button, buttonVariants } from "../ui/button";
import type { MenuHandle } from "../ui/menu";
import { Select } from "../ui/select";
import { CardMenu } from "./card-menu";
import { Mashup } from "./mashup";
import { useRequiredSession } from "./session";
import { date, DeleteButton, Helix, Palette } from "./shared";

type Tab = "history" | "library" | "mashup";
const tabs: [Tab, string][] = [
  ["history", "Scan history"],
  ["library", "Library"],
  ["mashup", "Mashup"],
];
const running = ({ status }: LibraryItem) =>
  status === "queued" || status === "scanning";

export function Dashboard({ tab }: { tab: Tab }) {
  const session = useRequiredSession();
  const email = session.data?.email;
  const library = useQuery({
    queryKey: ["library"],
    queryFn: () => api.library(),
    enabled: Boolean(email),
    refetchInterval: ({ state }) => (state.data?.some(running) ? 1500 : false),
  });

  const error = session.error ?? library.error;
  if (error && !library.data) return <p role="alert">{explain(error)}</p>;
  if (!email || !library.data)
    return (
      <p role="status">
        <Helix />
        Loading your designs
      </p>
    );

  return (
    <>
      <h1>Your designs</h1>
      <NewScan />
      <nav className="tabs" aria-label="Dashboard">
        {tabs.map(([key, label]) => (
          <Link
            key={key}
            href={`/dashboard?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "history" && <History items={library.data} />}
      {tab === "library" && (
        <Saved items={library.data.filter((item) => item.saved)} />
      )}
      {tab === "mashup" && (
        <Mashup
          items={library.data.filter((item) => item.status === "completed")}
        />
      )}
    </>
  );
}

function NewScan() {
  const client = useQueryClient();
  const [url, setUrl] = useState("");
  const [pages, setPages] = useState(12);
  const [fullText, setFullText] = useState(true);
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
      return api.scanSite(target, pages, fullText);
    },
    onSuccess: () => {
      setUrl("");
      return client.invalidateQueries({ queryKey: ["library"] });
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
          options={[1, 6, 12, 20, 30].map((count) => ({
            value: count,
            label: count === 1 ? "1 page" : `Up to ${count} pages`,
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
      <p id="site-status" role="status" data-failed={scan.isError}>
        {scan.error
          ? explain(scan.error)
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
  if (status === "completed") return "Ready";
  if (!progress) return "Starting";
  return progress.scanned
    ? `${progress.step} (${progress.scanned} of up to ${progress.total} pages)`
    : progress.step;
}

function History({ items }: { items: LibraryItem[] }) {
  const remove = useDelete();
  if (!items.length)
    return <p className="empty">Scan a website to start your history</p>;
  return (
    <>
      {remove.error && <p role="alert">{explain(remove.error)}</p>}
      <ul className="history">
        {items.map((item) => (
          <li key={item.id}>
            <div>
              {item.status === "completed" ? (
                <Link href={`/dashboard/${item.id}`}>{item.name}</Link>
              ) : (
                <span>{item.name}</span>
              )}
              <small data-failed={item.status === "failed"} role="status">
                {running(item) && <Helix />}
                {statusText(item)}
              </small>
            </div>
            <Palette colors={item.palette} />
            <time dateTime={item.createdAt}>
              {date.format(new Date(item.createdAt))}
            </time>
            <DeleteButton
              name={item.name}
              pending={remove.isPending}
              onDelete={() => remove.mutate(item.id)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function Saved({ items }: { items: LibraryItem[] }) {
  const [filter, setFilter] = useState("");
  const menu = useRef<MenuHandle>(null);
  const [target, setTarget] = useState<LibraryItem>();
  function openMenu(event: MouseEvent, item: LibraryItem) {
    // Shift with a right click always reaches the browser's menu.
    if (event.shiftKey && event.button === 2) return;
    event.preventDefault();
    flushSync(() => setTarget(item));
    menu.current?.open(event.clientX, event.clientY);
  }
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
            <Link
              href={`/dashboard/${item.id}`}
              onContextMenu={(event) => openMenu(event, item)}
            >
              {item.thumbnail ? (
                /* The API serves this image, outside Next.js optimization. */
                <img src={item.thumbnail} alt="" loading="lazy" />
              ) : (
                <span className="blank">
                  {item.kind === "mashup" ? "Mashup" : "No preview"}
                </span>
              )}
              <Palette colors={item.palette} />
              <b>{item.name}</b>
              <small>{item.font ?? "System font"}</small>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href="/dashboard?tab=mashup"
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        Combine designs
      </Link>
      <CardMenu
        ref={menu}
        item={target}
        onClose={() => menu.current?.close()}
      />
    </>
  );
}
