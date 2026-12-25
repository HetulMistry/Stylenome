import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LibraryItem } from "@stylenome/api-client";
import { useState } from "react";
import { ArrowUpRight, Bookmark, ScanSearch } from "lucide-react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button } from "../ui/button";
import { DeleteButton, Palette, Stats } from "./shared";

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export function Bookmarks({
  email,
  items,
  onScan,
}: {
  email: string;
  items: LibraryItem[];
  onScan: (button: HTMLButtonElement, url: string) => void;
}) {
  const client = useQueryClient();
  const queryKey = ["library", "bookmarks", email];
  const links = useQuery({
    queryKey,
    queryFn: () => api.bookmarks(),
    retry: false,
  });
  const refresh = () => client.invalidateQueries({ queryKey });
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const save = useMutation({
    mutationFn: (target: string) => api.bookmark(target),
    onSuccess: (entry) => {
      setMessage(
        links.data?.some((link) => link.id === entry.id)
          ? "Already bookmarked"
          : "Page bookmarked",
      );
      setUrl("");
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteBookmark(id),
    onSuccess: () => {
      setMessage("Bookmark removed");
      return refresh();
    },
  });
  const busy = save.isPending || remove.isPending;
  const designOf = (url: string) =>
    items.find((item) => item.link && item.url && host(item.url) === host(url));
  const scanned = links.data?.filter(({ url }) => designOf(url)).length ?? 0;
  return (
    <>
      {links.data && links.data.length > 0 && (
        <Stats
          label="Bookmark totals"
          items={[
            { name: "Bookmarks", value: links.data.length },
            {
              name: "Websites",
              value: new Set(links.data.map(({ url }) => host(url))).size,
            },
            { name: "Already scanned", value: scanned },
            { name: "Still to scan", value: links.data.length - scanned },
          ]}
        />
      )}
      <form
        className="scan-form site-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const value = url.trim();
          const target = /^[a-z][a-z0-9+.-]*:/i.test(value)
            ? value
            : "https://" + value;
          if (
            !/^https?:\/\//i.test(target) ||
            !URL.canParse(target) ||
            new URL(target).username ||
            new URL(target).password
          ) {
            setMessage("Enter an HTTP or HTTPS address without credentials");
            return;
          }
          save.mutate(target);
        }}
      >
        <label htmlFor="bookmark">Page address</label>
        <div>
          <input
            type="url"
            id="bookmark"
            placeholder="example.com/pricing"
            maxLength={2048}
            value={url}
            disabled={busy}
            aria-describedby="bookmark-status"
            onChange={(event) => {
              setUrl(event.target.value);
              setMessage("");
              save.reset();
            }}
          />
          <Button type="submit" disabled={busy}>
            <Bookmark aria-hidden />
            {save.isPending ? "Saving…" : "Bookmark page"}
          </Button>
        </div>
        <p id="bookmark-status" role="status">
          {message || "Save a link without visiting or scanning the page"}
        </p>
      </form>
      {save.error && <p role="alert">{explain(save.error)}</p>}
      {remove.error && <p role="alert">{explain(remove.error)}</p>}
      {links.error && (
        <p role="alert">
          {explain(links.error)}{" "}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void links.refetch()}
          >
            Retry
          </Button>
        </p>
      )}
      {links.isPending && <p role="status">Loading bookmarks</p>}
      {links.data?.length === 0 && (
        <div className="empty">
          <strong>No bookmarks yet</strong>
          <p>
            Collect pricing pages, dashboards or landing pages you admire, then
            scan them when you are ready
          </p>
        </div>
      )}
      <ul className="bookmark-list">
        {links.data?.map(({ id, url }) => {
          const design = designOf(url);
          return (
            <li key={id}>
              <Bookmark aria-hidden />
              <a href={url} target="_blank" rel="noopener noreferrer">
                {new URL(url).hostname} <ArrowUpRight aria-hidden />
                <small>{url}</small>
              </a>
              {design && (
                <a href={"/dashboard/" + design.id} className="bookmark-design">
                  <Palette colors={design.palette} />
                  View design
                </a>
              )}
              <Button
                size="sm"
                variant="outline"
                aria-haspopup="dialog"
                aria-label={`Scan ${url}`}
                onClick={(event) => onScan(event.currentTarget, url)}
              >
                <ScanSearch aria-hidden /> Scan
              </Button>
              <DeleteButton
                compact
                name={url}
                pending={busy}
                onDelete={() => remove.mutate(id)}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}
