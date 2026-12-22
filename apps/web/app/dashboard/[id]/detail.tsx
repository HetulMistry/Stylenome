"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LibraryDetail } from "@stylenome/api-client";
import { ArrowLeft, Check, Download, Play, RefreshCw } from "lucide-react";
import { useState } from "react";
import { api } from "../../../lib/api";
import { explain } from "../../account";
import { Button, buttonVariants } from "../../ui/button";
import { useRequiredSession } from "../session";
import { ColorSwatch } from "../color-swatch";
import { Comparison } from "./compare";
import { DesignExports, ComponentComparison } from "./exports";
import { Sharing } from "./sharing";
import { Themes } from "./themes";
import { DesignBrief } from "./brief";
import { date, DeleteButton, Helix, running, useRescan } from "../shared";

const files = ["DESIGN.md", "CLAUDE.md", "AGENTS.md"];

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
    <section className="indexing" aria-labelledby="indexing-title">
      <h2 id="indexing-title">
        <Helix />
        {heading}
      </h2>
      <p>
        You can close this tab. Keep Stylenome running and return through{" "}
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
              ? "Your scan will start when the current job finishes."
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
  const email = useRequiredSession().data?.email;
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

  if (design.error && !design.data)
    return <p role="alert">{explain(design.error)}</p>;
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
      <div className="dashboard-title">
        <div>
          <h1>{item.name}</h1>
          <p>
            {item.url ?? "Mashup"} · {date.format(new Date(item.createdAt))}
          </p>
        </div>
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
          <DeleteButton
            name={item.name}
            pending={remove.isPending}
            onDelete={() => remove.mutate()}
          />
        </div>
      </div>
      {error && <p role="alert">{explain(error)}</p>}
      {item.kind === "scan" && item.link && !item.brand && (
        <p className="design-status">
          This older kit includes design tokens and source information. Rescan
          to add individual logos and images.
        </p>
      )}
      <form
        className="rename"
        key={item.name}
        onSubmit={(event) => {
          event.preventDefault();
          const name = String(
            new FormData(event.currentTarget).get("name") ?? "",
          ).trim();
          if (name && name !== item.name) save.mutate({ name });
        }}
      >
        <label htmlFor="rename">Name</label>
        <input
          id="rename"
          name="name"
          defaultValue={item.name}
          maxLength={100}
        />
        <Button type="submit" variant="outline" size="sm">
          Rename
        </Button>
      </form>
      {running(item) ? (
        <Indexing item={item} offline={Boolean(design.error)} />
      ) : (
        (item.status !== "completed" || item.failure) && (
          <p role="status" className="design-status">
            {item.failure ?? "The scan failed. Try scanning again."}
          </p>
        )
      )}
      {item.markdown && <Result item={item} />}
    </>
  );
}

const motionLabels: Record<string, string> = {
  load: "On load",
  scroll: "On scroll",
  hover: "On hover",
  focus: "On focus",
  click: "On click",
};

function Motion({
  motion: { summary, files },
}: {
  motion: NonNullable<LibraryDetail["motion"]>;
}) {
  const [preview, setPreview] = useState(false);
  const replay = files.find(({ name }) => name === "replay.html");
  return (
    <section className="block" aria-labelledby="motion">
      <h2 id="motion">Motion</h2>
      {!summary ? (
        <p>The motion of this website could not be read</p>
      ) : (
        <>
          <dl className="facts">
            {Object.entries(summary.counts).map(([trigger, count]) => (
              <div key={trigger}>
                <dt>{motionLabels[trigger] ?? trigger}</dt>
                <dd>{count}</dd>
              </div>
            ))}
            {summary.libraries.length > 0 && (
              <div>
                <dt>Libraries</dt>
                <dd>{summary.libraries.join(", ")}</dd>
              </div>
            )}
          </dl>
          <div className="row">
            {replay && (
              <>
                <Button
                  size="sm"
                  aria-expanded={preview}
                  onClick={() => setPreview(!preview)}
                >
                  <Play />
                  {preview ? "Hide replay" : "Preview animations"}
                </Button>
                <a
                  href={replay.url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Open replay in new tab
                </a>
              </>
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
          {preview && replay && (
            <iframe
              className="motion-preview"
              title="Reconstructed animations"
              src={replay.url}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
            />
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

function Result({ item }: { item: LibraryDetail }) {
  const link = item.link!;
  return (
    <>
      <nav className="report-links" aria-label="Jump to section">
        <a href="#use-title">Files</a>
        {item.brief && <a href="#brief">Brief</a>}
        <a href="#exports">Exports</a>
        <a href="#colors">Colors</a>
        <a href="#type">Type scale</a>
        {item.screenshots.length > 0 && <a href="#shots">Screenshots</a>}
        {item.provenance && <a href="#origin">Sources</a>}
        {item.pages.length > 0 && <a href="#pages">Page patterns</a>}
      </nav>
      <section className="use" aria-labelledby="use-title">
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

      {item.brief && <DesignBrief id={item.id} brief={item.brief} />}

      {item.kind === "scan" && <Comparison item={item} />}
      <DesignExports item={item} />
      <ComponentComparison item={item} />
      {item.themes && <Themes pages={item.themes.pages} />}
      {item.motion && <Motion motion={item.motion} />}

      {item.principles && (
        <section className="block" aria-labelledby="philosophy">
          <h2 id="philosophy">{item.principles.summary}</h2>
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

      <section className="block" aria-labelledby="colors">
        <h2 id="colors">Colors</h2>
        <ul className="swatches">
          {item.colors.map(({ hex, role }) => (
            <li key={role + hex}>
              <ColorSwatch role={role} hex={hex} />
              <b>{role}</b>
              <code>{hex}</code>
            </li>
          ))}
        </ul>
      </section>

      <section className="block" aria-labelledby="type">
        <h2 id="type">Type scale</h2>
        <ul className="specimens">
          {item.type.map(({ role, size, weight }) => (
            <li key={role}>
              <span
                style={{ fontSize: Math.min(size, 56), fontWeight: weight }}
              >
                {role}
              </span>
              <code>
                {size}px / {weight}
              </code>
            </li>
          ))}
        </ul>
      </section>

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

      {item.pages.length > 0 && (
        <section className="block" aria-labelledby="pages">
          <h2 id="pages">Page patterns</h2>
          {!item.provenance && item.coverage && (
            <p>
              {item.coverage.scanned} pages read of {item.coverage.discovered}{" "}
              found
            </p>
          )}
          <dl className="facts">
            {item.pages.map(({ path, sections }) => (
              <div key={path}>
                <dt>{path}</dt>
                <dd>{sections.join(", ") || "single view"}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <details className="source-file">
        <summary>Read the whole design file</summary>
        <pre tabIndex={0}>{item.markdown}</pre>
      </details>
    </>
  );
}
