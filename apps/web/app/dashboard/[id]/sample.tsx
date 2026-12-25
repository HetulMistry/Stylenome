import type { LibraryDetail } from "@stylenome/api-client";
import { useState, type CSSProperties } from "react";
import { Button } from "../../ui/button";
import { applied } from "./sample-style";

type Components = NonNullable<LibraryDetail["components"]>["components"];
type Variant = Components[number]["variants"][number];

const words: Record<string, string> = {
  button: "Get started",
  input: "name@example.com",
  badge: "New",
  tab: "Overview",
  card: "A card holds one idea and the action that follows from it",
};

/** The measured variants of one component, drawn with their own styles. */
export function ComponentSample({
  kind,
  variants,
  colors,
  families,
}: {
  kind: string;
  variants: Variant[];
  colors: LibraryDetail["colors"];
  families: { role: string; stack: string }[] | undefined;
}) {
  const [state, setState] = useState<string>();
  const shown = variants.slice(0, 4);
  const states = [
    ...new Set(
      shown.flatMap((variant) => variant.states?.map((s) => s.state) ?? []),
    ),
  ];
  // The first color of a role is the main one. The names stay inside the stage.
  const roles = Object.fromEntries(
    [...colors]
      .reverse()
      .filter(({ role }) => role !== "other")
      .map(({ role, hex }) => [`--color-${role}`, hex]),
  );
  return (
    <>
      <div
        className="sample-stage"
        role="img"
        aria-label={`${kind}, ${shown.length} of ${variants.length} variants${state ? ` in the ${state} state` : ""}`}
        style={
          {
            ...roles,
            fontFamily: families?.find(({ role }) => role === "body")?.stack,
          } as CSSProperties
        }
      >
        {shown.map((variant, i) => (
          <span
            key={i}
            data-kind={kind}
            style={applied(
              variant.style,
              variant.states
                ?.filter((rule) => rule.state === state)
                .map((rule) => rule.declarations),
            )}
          >
            {words[kind] ?? kind}
          </span>
        ))}
      </div>
      {states.length > 0 && (
        <div className="row" role="group" aria-label={`State of the ${kind}`}>
          {states.map((name) => (
            <Button
              key={name}
              size="sm"
              variant="outline"
              aria-pressed={state === name}
              onClick={() => setState(state === name ? undefined : name)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
