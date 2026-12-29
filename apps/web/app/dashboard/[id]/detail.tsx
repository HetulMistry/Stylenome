"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, type LibraryDetail } from "@stylenome/api-client";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Download,
  Pencil,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { api } from "../../../lib/api";
import { explain, useRequiredSession } from "../../account";
import { Button, buttonVariants } from "../../ui/button";
import { Failure } from "../../ui/failure";
import { ColorSwatch } from "../color-swatch";
import { DesignFace } from "../design-face";
import {
  date,
  DeleteButton,
  Helix,
  plural,
  running,
  useRescan,
} from "../shared";
import { Report } from "./report";

function Indexing({
  item,
  offline,
}: {
  item: LibraryDetail;
  offline: boolean;
}) {
  const progress = item.progress;
  const heading =
    item.status === "queued"
      ? "Waiting to index"
      : progress?.phase === "text"
        ? "Saving page text"
        : progress?.phase === "motion"
          ? "Recording interactions"
          : progress?.phase === "analysis"
            ? "Building the design system"
            : "Indexing website";
  return (
    <section className="panel indexing" aria-labelledby="indexing-title">
      <h2 id="indexing-title">
        <Helix />
        {heading}
      </h2>
      <p>
        You can close this tab and come back through{" "}
        <a className="text-link" href="/dashboard?tab=history">
          Scan history
        </a>
        .
      </p>
      <dl>
        <div>
          <dt>Pages indexed</dt>
          <dd>{progress?.scanned ?? 0}</dd>
        </div>
        <div>
          <dt>Discovered</dt>
          <dd>{progress?.discovered ?? "—"}</dd>
        </div>
        <div>
          <dt>Failed</dt>
          <dd>{progress?.failed ?? 0}</dd>
        </div>
      </dl>
      <p role="status">
        {offline
          ? "Connection interrupted. Retrying for updates…"
          : (progress?.step ??
            (item.status === "queued"
              ? item.ahead
                ? `${plural(item.ahead, "scan")} will start before yours.`
                : "Your scan starts next."
              : "Opening the website…"))}
      </p>
      {Boolean(progress?.recent?.length) && (
        <div className="indexed-paths">
          <h3>Recently indexed</h3>
          <ul>
            {progress?.recent?.map((path, i) => (
              <li key={i}>
                <Check aria-hidden="true" />
                <code>{path}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function DesignDetail({ id }: { id: string }) {
  const client = useQueryClient();
  const session = useRequiredSession();
  const email = session.data?.email;
  const design = useQuery({
    queryKey: ["library", id],
    queryFn: () => api.libraryItem(id),
    enabled: Boolean(email),
    refetchInterval: ({ state }) =>
      state.data &&
      (running(state.data) || state.data.brief?.status === "writing")
        ? 1500
        : false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ["library"] });
  const save = useMutation({
    mutationFn: (change: { name?: string; saved?: boolean }) =>
      api.updateItem(id, change),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteItem(id),
    onSuccess: async () => {
      window.location.replace("/dashboard");
      client.removeQueries({ queryKey: ["library", id] });
      await refresh();
    },
  });

  const rescan = useRescan();
  const [renaming, setRenaming] = useState(false);

  const missed = session.error ?? design.error;
  if (missed && !design.data)
    return missed instanceof ApiRequestError && missed.status === 404 ? (
      <Failure
        title="Design not found"
        text="It may have been deleted, or it belongs to another account."
      >
        <a href="/dashboard" className={buttonVariants()}>
          All designs
        </a>
      </Failure>
    ) : (
      <Failure title="This design did not load" text={explain(missed)}>
        <Button
          onClick={() => void (session.error ? session : design).refetch()}
        >
          Try again
        </Button>
      </Failure>
    );
  if (!design.data) return <p role="status">Loading the design</p>;
  const item = design.data;
  const error = save.error ?? remove.error ?? rescan.error;

  if (running(item) && !item.markdown)
    return (
      <>
        <a href="/dashboard" className="text-link">
          <ArrowLeft /> All designs
        </a>
        <div className="dashboard-title">
          <div>
            <h1>{item.name}</h1>
            <p>{item.url}</p>
          </div>
          <DeleteButton
            name={item.name}
            pending={remove.isPending}
            onDelete={() => remove.mutate()}
          />
        </div>
        {remove.error && <p role="alert">{explain(remove.error)}</p>}
        <Indexing item={item} offline={Boolean(design.error)} />
      </>
    );

  return (
    <>
      <a href="/dashboard" className="text-link">
        <ArrowLeft /> All designs
      </a>
      <section className="report-cover" aria-label="Design">
        {(item.thumbnail ?? item.palette.length > 0) && (
          <DesignFace item={item} />
        )}
        <div>
          {renaming ? (
            <form
              className="rename"
              onKeyDown={(event) => {
                if (event.key === "Escape") setRenaming(false);
              }}
              onSubmit={(event) => {
                event.preventDefault();
                const name = String(
                  new FormData(event.currentTarget).get("name") ?? "",
                ).trim();
                if (name && name !== item.name) save.mutate({ name });
                setRenaming(false);
              }}
            >
              <input
                name="name"
                aria-label="Name"
                defaultValue={item.name}
                maxLength={100}
                autoFocus
                onFocus={(event) => event.target.select()}
              />
              <Button type="submit" size="sm">
                Save
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRenaming(false)}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <h1>{item.name}</h1>
          )}
          <p>
            {item.url ? (
              <a href={item.url} target="_blank" rel="noopener noreferrer">
                {item.url.replace(/^https?:\/\/|\/$/g, "")}
                <ArrowUpRight aria-hidden />
              </a>
            ) : (
              "Mashup"
            )}{" "}
            · {date.format(new Date(item.rescannedAt ?? item.createdAt))}
          </p>
          {!running(item) && (item.status !== "completed" || item.failure) && (
            <p role="status" className="design-status">
              {item.failure ?? "The scan failed. Try scanning again."}
            </p>
          )}
          {item.principles && <p>{item.principles.summary}</p>}
          {item.palette.length > 0 && (
            <div className="cover-chips">
              {item.palette.slice(0, 7).map((hex) => (
                <ColorSwatch key={hex} hex={hex} role={item.name} />
              ))}
            </div>
          )}
          <div className="row">
            {item.kind === "scan" && item.link && (
              <a
                id="download-brand-kit"
                className={buttonVariants({ size: "sm" })}
                href={api.designDownload(item.id, "brand-kit.zip")}
              >
                <Download aria-hidden /> Download brand kit
              </a>
            )}
            <Button
              variant="outline"
              size="sm"
              aria-pressed={item.saved}
              aria-disabled={save.isPending}
              onClick={() => save.mutate({ saved: !item.saved })}
            >
              {item.saved ? <Check /> : null}
              {item.saved ? "In library" : "Save to library"}
            </Button>
            {item.url && (
              <Button
                variant="outline"
                size="sm"
                aria-disabled={rescan.isPending || running(item)}
                onClick={() => {
                  if (!rescan.isPending && !running(item)) rescan.mutate(id);
                }}
              >
                <RefreshCw />
                {running(item) && item.markdown ? "Rescanning" : "Rescan"}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              aria-expanded={renaming}
              onClick={() => setRenaming(!renaming)}
            >
              <Pencil aria-hidden /> Rename
            </Button>
            <DeleteButton
              name={item.name}
              pending={remove.isPending}
              onDelete={() => remove.mutate()}
            />
          </div>
        </div>
      </section>
      {error && <p role="alert">{explain(error)}</p>}
      {item.kind === "scan" && item.link && !item.brand && (
        <p className="design-status">
          This older kit includes design tokens and source information. Rescan
          to add individual logos and images.
        </p>
      )}
      {running(item) && (
        <Indexing item={item} offline={Boolean(design.error)} />
      )}
      {item.markdown && <Report item={item} />}
    </>
  );
}
