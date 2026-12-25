import {
  useImperativeHandle,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "../ui/button";
import type { Ink } from "./inks";

/** Lifts the colors of one design, or settles the ribbon without an ID. */
export type Preview = (id?: string) => void;

/** Slats drawn for one color, so a shared white cannot fill the ribbon. */
const mostSlats = 6;

const count = (total: number, noun: string) =>
  `${total} ${noun}${total === 1 ? "" : "s"}`;

/** Runs a filter change so the remaining designs glide to their new places. */
function deal(change: () => void) {
  if (
    typeof ViewTransition === "undefined" ||
    !("types" in ViewTransition.prototype) ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return change();
  document.startViewTransition({
    update: () => flushSync(change),
    types: ["deal"],
  });
}

/** Every color in the listed designs. Choosing one filters the list to it. */
export function InkRibbon({
  ref,
  inks,
  total,
  picked,
  onPick,
}: {
  ref: Ref<Preview>;
  inks: Ink[];
  total: number;
  picked: Ink | undefined;
  onPick: (hex?: string) => void;
}) {
  const [lit, setLit] = useState<string>();
  const [hovered, setHovered] = useState<Ink>();
  useImperativeHandle(ref, () => setLit, []);
  const pick = (hex?: string) => deal(() => onPick(hex));
  const shown = hovered ?? picked;
  let slat = 0;
  const names = [...new Set(shown?.designs.map((item) => item.name))];
  return (
    <fieldset className="ink-ribbon">
      <legend className="sr-only">Show designs by color</legend>
      <div
        className="ink-slats"
        data-lit={inks.some(({ designs }) =>
          designs.some(({ id }) => id === lit),
        )}
        onPointerLeave={() => setHovered(undefined)}
      >
        {inks.map((ink) => (
          <label
            key={ink.hex}
            style={
              {
                "--ink": ink.hex,
                flexGrow: Math.min(ink.designs.length, mostSlats),
              } as CSSProperties
            }
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setHovered(ink);
            }}
          >
            <input
              type="radio"
              name="ink"
              aria-label={`${ink.hex}, ${count(ink.designs.length, "design")}`}
              checked={ink === picked}
              onChange={() => pick(ink.hex)}
              // A radio cannot be unchecked, so choosing it again clears it.
              onClick={() => ink === picked && pick()}
            />
            {ink.designs.slice(0, mostSlats).map((item, i) => (
              <span
                key={item.id}
                data-lit={
                  i ===
                  Math.min(
                    ink.designs.findIndex(({ id }) => id === lit),
                    mostSlats - 1,
                  )
                }
                style={
                  { "--wave": Math.sin(slat++ / 4).toFixed(3) } as CSSProperties
                }
              />
            ))}
          </label>
        ))}
      </div>
      <div className="ink-caption">
        {shown ? (
          <p>
            <code>{shown.hex}</code> {names.slice(0, 3).join(", ")}
            {names.length > 3 && ` and ${names.length - 3} more`}
          </p>
        ) : (
          <p>
            {count(inks.length, "color")} from {count(total, "design")}. Pick
            one to see where it is used
          </p>
        )}
        {picked && (
          <Button size="sm" variant="outline" onClick={() => pick()}>
            Show all
          </Button>
        )}
      </div>
      <p className="sr-only" role="status">
        {picked &&
          `Showing ${count(picked.designs.length, "design")} using ${picked.hex}`}
      </p>
    </fieldset>
  );
}
