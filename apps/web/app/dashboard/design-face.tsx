import type { LibraryItem } from "@stylenome/api-client";
import type { CSSProperties } from "react";

/** The picture on a design card, with its palette tucked in as paint chips. */
export function DesignFace({ item }: { item: LibraryItem }) {
  return item.thumbnail ? (
    <span className="card-face">
      <img src={item.thumbnail} alt="" loading="lazy" />
      <span className="card-deck">
        {item.palette.slice(0, 7).map((color, i, colors) => (
          <span
            key={i}
            style={
              {
                "--blade": color,
                "--i": i - (colors.length - 1) / 2,
              } as CSSProperties
            }
          />
        ))}
      </span>
    </span>
  ) : item.palette.length ? (
    <span className="palette-print" aria-hidden>
      {item.palette.slice(0, 6).map((color, i, colors) => (
        <span
          key={i}
          style={
            {
              backgroundColor: color,
              "--layer": (colors.length - 1) / 2 - i,
            } as CSSProperties
          }
        />
      ))}
    </span>
  ) : (
    <span className="blank">
      {item.kind === "mashup" ? "Mashup" : "No preview"}
    </span>
  );
}
