import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowUpRight, Bookmark, ScanSearch } from "lucide-react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button } from "../ui/button";
import { DeleteButton } from "./shared";

export function Bookmarks({
  email,
  onScan,
}: {
  email: string;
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
  return (
    <>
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
      {links.data?.length === 0 && <p className="empty">No bookmarks yet</p>}
      <ul className="bookmark-list">
        {links.data?.map(({ id, url }) => (
          <li key={id}>
            <Bookmark aria-hidden />
            <a href={url} target="_blank" rel="noopener noreferrer">
              {new URL(url).hostname} <ArrowUpRight aria-hidden />
              <small>{url}</small>
            </a>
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
        ))}
      </ul>
    </>
  );
}
