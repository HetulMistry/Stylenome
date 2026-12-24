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

export const mcpCommand = (name: string, url: string) =>
  `claude mcp add --transport http stylenome-${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "design"
  } ${url}`;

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
