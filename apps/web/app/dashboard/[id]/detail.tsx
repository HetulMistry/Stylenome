"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LibraryDetail } from "@stylenome/api-client";
import { ArrowLeft, Check, Copy, Download } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "../../../lib/api";
import { explain } from "../../account";
import { Button, buttonVariants } from "../../ui/button";
import { useRequiredSession } from "../session";
import { buildPrompt, date, DeleteButton, Helix } from "../shared";

const files = ["DESIGN.md", "CLAUDE.md", "AGENTS.md"];

export function DesignDetail({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const email = useRequiredSession().data?.email;
  const design = useQuery({
    queryKey: ["library", id],
    queryFn: () => api.libraryItem(id),
    enabled: Boolean(email),
    refetchInterval: ({ state }) =>
      state.data?.status === "queued" || state.data?.status === "scanning"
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
      router.replace("/dashboard");
      client.removeQueries({ queryKey: ["library", id] });
      await refresh();
    },
  });

  if (design.error) return <p role="alert">{explain(design.error)}</p>;
  if (!design.data) return <p role="status">Loading the design</p>;
  const item = design.data;
  const error = save.error ?? remove.error;

  return (
    <>
      <Link href="/dashboard" className="text-link">
        <ArrowLeft /> All designs
      </Link>
      <div className="dashboard-title">
        <div>
          <h1>{item.name}</h1>
          <p>
            {item.url ?? "Mashup"} · {date.format(new Date(item.createdAt))}
          </p>
        </div>
        <div className="row">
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
          <DeleteButton
            name={item.name}
            pending={remove.isPending}
            onDelete={() => remove.mutate()}
          />
        </div>
      </div>
      {error && <p role="alert">{explain(error)}</p>}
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
      {item.status !== "completed" ? (
        <p role="status">
          {item.status !== "failed" && <Helix />}
          {item.failure ?? item.progress?.step ?? "Waiting to start"}
        </p>
      ) : (
        <Result item={item} />
      )}
    </>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("copied");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 2000);
      }}
    >
      {state === "copied" ? <Check /> : <Copy />}
      <span aria-live="polite">
        {state === "copied"
          ? "Copied"
          : state === "failed"
            ? "Copy failed"
            : label}
      </span>
    </Button>
  );
}

function Result({ item }: { item: LibraryDetail }) {
  const link = item.link!;
  const prompt = buildPrompt(link);
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(link);
  return (
    <>
      <section className="use" aria-labelledby="use-title">
        <h2 id="use-title">Use this design</h2>
        <div className="row">
          <input
            readOnly
            aria-label="Design file link"
            value={link}
            onFocus={(event) => event.target.select()}
          />
          <CopyButton label="Copy link" text={link} />
          <CopyButton label="Copy prompt" text={prompt} />
        </div>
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
        {local && (
          <p>
            This link works for tools running on this computer, such as Claude
            Code. For Claude on the web, download the file and attach it
          </p>
        )}
      </section>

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
            <li key={hex}>
              <span style={{ backgroundColor: hex }} />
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
