"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryDetail } from "@stylenome/api-client";
import { PenLine, RefreshCw } from "lucide-react";
import { Fragment } from "react";
import type { ReactNode } from "react";
import { api } from "../../../lib/api";
import { explain, useSession } from "../../account";
import { Button } from "../../ui/button";
import { date, Helix } from "../shared";

type Brief = NonNullable<LibraryDetail["brief"]>;

function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
        <code key={index}>{part.slice(1, -1)}</code>
      ) : part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
        <em key={index}>{part.slice(1, -1)}</em>
      ) : (
        <Fragment key={index}>{part}</Fragment>
      ),
    );
}

/** Headings, bullets and paragraphs only. Nothing is rendered as HTML. */
function Body({ text }: { text: string }) {
  return (
    <div className="brief-body">
      {text.split("\n").map((raw, index) => {
        const line = raw.trimEnd();
        const bullet = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(line);
        if (!line.trim() || /^\s*-{3,}\s*$/.test(line)) return null;
        if (/^#{1,6}\s/.test(line))
          return <h4 key={index}>{inline(line.replace(/^#+\s*/, ""))}</h4>;
        if (bullet)
          return (
            <p
              key={index}
              className="bullet"
              style={{ marginInlineStart: Math.min(bullet[1]!.length, 8) * 8 }}
            >
              {inline(bullet[3]!)}
            </p>
          );
        return <p key={index}>{inline(line.trim())}</p>;
      })}
    </div>
  );
}

export function DesignBrief({ id, brief }: { id: string; brief: Brief }) {
  const client = useQueryClient();
  const write = useMutation({
    mutationFn: () => api.writeBrief(id),
    onSettled: () => client.invalidateQueries({ queryKey: ["library", id] }),
  });
  const shared = Boolean(useSession().data?.maxPages);
  const writing = brief.status === "writing" || write.isPending;
  const written = brief.sections.length > 0;

  return (
    <section className="block" aria-labelledby="brief">
      <div className="brief-heading">
        <h2 id="brief">Design brief</h2>
        {brief.available && !writing && written && (
          <Button variant="ghost" size="sm" onClick={() => write.mutate()}>
            <RefreshCw aria-hidden /> Rewrite the brief
          </Button>
        )}
      </div>
      {brief.status === "ready" && brief.model && brief.writtenAt && (
        <p>
          The philosophy, structure and experience of this platform, written by{" "}
          {brief.model} on {date.format(new Date(brief.writtenAt))}. It is part
          of the design file and the MCP link
        </p>
      )}
      {!brief.available && brief.status === "none" && (
        <p>
          {shared
            ? "No AI model is connected here, so this design has its measurements without a written brief"
            : "Set STYLENOME_AI_PROVIDER in .env, for example to openrouter with a free model, and restart the API. A model then writes the philosophy, information architecture, layout and experience of each scanned platform in depth"}
        </p>
      )}
      {brief.status === "none" && brief.available && (
        <p>
          No brief yet. A model reads the measurements, the text and the
          screenshots and writes the platform&apos;s design in depth
        </p>
      )}
      {writing && (
        <p role="status" className="design-status">
          <Helix />
          {brief.step ?? "Starting"}. A free model can take a few minutes
        </p>
      )}
      {(brief.failure || write.error) && (
        <p role="alert">{brief.failure ?? explain(write.error!)}</p>
      )}
      {brief.skipped.length > 0 && (
        <p>Not written this time: {brief.skipped.join(", ")}</p>
      )}
      {brief.available && !writing && !written && (
        <Button size="sm" onClick={() => write.mutate()}>
          <PenLine aria-hidden /> Write the brief
        </Button>
      )}
      {brief.sections.map(({ id: part, title, body }, index) => (
        <details key={part} className="brief" open={index === 0}>
          <summary>{title}</summary>
          <Body text={body} />
        </details>
      ))}
    </section>
  );
}
