"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryItem } from "@stylenome/api-client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { Button } from "../ui/button";

export const date = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

export const buildPrompt = (link: string) =>
  `Read the design file at ${link} (use curl if your web tool cannot open local addresses), open the screenshots it lists, and build me an app in this design: `;

/** What a person opens. The link itself is a text file for coding tools. */
export const pageLink = (link: string) => new URL("preview.html", link).href;

export const mcpName = (name: string) =>
  `stylenome-${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "design"
  }`;

export const mcpCommand = (name: string, url: string) =>
  `claude mcp add --transport http ${mcpName(name)} ${url}`;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function ago(at: string) {
  const minutes = Math.round((Date.parse(at) - Date.now()) / 60_000);
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}

export const plural = (total: number, noun: string) =>
  `${total.toLocaleString("en")} ${noun}${total === 1 ? "" : "s"}`;

/** Headline counts in one strip. */
export function Stats({
  label,
  items,
}: {
  label: string;
  items: { name: string; value: number | string; note?: string }[];
}) {
  return (
    <dl className="stats" aria-label={label}>
      {items.map(({ name, value, note }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            {typeof value === "number" ? value.toLocaleString("en") : value}
            {note && <small>{note}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Helix() {
  return (
    <span className="helix" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function Palette({ colors }: { colors: string[] }) {
  return (
    <span className="strip" aria-hidden="true">
      {colors.slice(0, 7).map((color) => (
        <span key={color} style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

export const running = ({ status }: LibraryItem) =>
  status === "queued" || status === "scanning";

export function useRescan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.rescanItem(id),
    onSettled: () => client.invalidateQueries({ queryKey: ["library"] }),
  });
}

export function useDelete() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteItem(id),
    onSettled: () => client.invalidateQueries({ queryKey: ["library"] }),
  });
}

export function DeleteButton({
  compact = false,
  name,
  pending,
  onDelete,
}: {
  compact?: boolean;
  name: string;
  pending: boolean;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      className={confirming ? "danger" : undefined}
      title={compact && !confirming ? "Delete design" : undefined}
      aria-label={`${confirming ? "Confirm deleting" : "Delete"} ${name}`}
      aria-disabled={pending}
      onBlur={() => setConfirming(false)}
      onClick={() => {
        if (pending) return;
        if (confirming) onDelete();
        else setConfirming(true);
      }}
    >
      {confirming ? (
        "Confirm delete"
      ) : compact ? (
        <Trash2 aria-hidden />
      ) : (
        "Delete"
      )}
    </Button>
  );
}

export function statusText({ status, progress, failure, ahead }: LibraryItem) {
  if (status === "failed") return failure ?? "Failed";
  if (status === "queued")
    return ahead
      ? `Waiting behind ${plural(ahead, "scan")}`
      : "Waiting to start";
  if (status === "completed") return failure ?? "Ready";
  if (!progress) return "Starting";
  return progress.scanned
    ? `${progress.step} (${progress.scanned} indexed)`
    : progress.step;
}
