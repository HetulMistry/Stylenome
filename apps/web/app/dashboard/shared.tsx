"use client";

import { useState } from "react";
import { Button } from "../ui/button";

export const date = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** What to paste into a coding tool to build with a design. */
export const buildPrompt = (link: string) =>
  `Read the design file at ${link} (use curl if your web tool cannot open local addresses), open the screenshots it lists, and build me an app in this design: `;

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

/** The colors of a design in one strip, its quickest fingerprint. */
export function Palette({ colors }: { colors: string[] }) {
  return (
    <span className="strip" aria-hidden="true">
      {colors.slice(0, 7).map((color) => (
        <span key={color} style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

export function DeleteButton({
  name,
  pending,
  onDelete,
}: {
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
      aria-label={`${confirming ? "Confirm deleting" : "Delete"} ${name}`}
      aria-disabled={pending}
      onBlur={() => setConfirming(false)}
      onClick={() => {
        if (pending) return;
        if (confirming) onDelete();
        else setConfirming(true);
      }}
    >
      {confirming ? "Confirm delete" : "Delete"}
    </Button>
  );
}
