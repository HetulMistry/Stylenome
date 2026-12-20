import type { LibraryItem } from "@stylenome/api-client";
import { useRef, useState } from "react";
import { Button, buttonVariants } from "../ui/button";
import { Palette } from "./shared";

function useSelection(
  items: LibraryItem[],
  visible: LibraryItem[],
  initial?: string[],
) {
  const editing = initial !== undefined;
  const eligible = (item: LibraryItem) =>
    item.link && (editing || item.kind === "scan");
  const ids = visible.filter(eligible).map((item) => item.id);
  const [checked, setChecked] = useState(() => new Set(initial));
  const anchor = useRef<{
    id: string;
    before: Set<string>;
    select: boolean;
  } | null>(null);
  const selected = items.filter(
    (item) => eligible(item) && checked.has(item.id),
  );
  const count = selected.length;
  const query = new URLSearchParams({ tab: "mashup" });
  for (const item of selected) query.append("source", item.id);

  function toggle(target: string, select: boolean, shift: boolean) {
    const start = anchor.current;

    if (start && shift) {
      const from = ids.indexOf(start.id);
      const to = ids.indexOf(target);
      if (from >= 0 && to >= 0) {
        // Rebuild from the original click so moving the endpoint can shrink the range.
        const next = new Set(checked);
        ids.forEach((id, index) => {
          const inside =
            index >= Math.min(from, to) && index <= Math.max(from, to);
          if (inside ? start.select : start.before.has(id)) next.add(id);
          else next.delete(id);
        });
        setChecked(next);
        return;
      }
    }
    anchor.current = { id: target, before: checked, select };
    const next = new Set(checked);
    if (select) next.add(target);
    else next.delete(target);
    setChecked(next);
  }

  function checkbox(item: LibraryItem) {
    if (!eligible(item)) return null;
    return (
      <label className="mix-check">
        <input
          type="checkbox"
          aria-label={`Select ${item.name} for mashup`}
          checked={checked.has(item.id)}
          onChange={(event) => {
            const click = event.nativeEvent;
            toggle(
              item.id,
              event.target.checked,
              click instanceof MouseEvent && click.shiftKey,
            );
          }}
        />
        {editing && (
          <span>
            {item.name}
            <small>{item.url ?? "Saved mashup"}</small>
          </span>
        )}
      </label>
    );
  }

  function toolbar() {
    const label = editing ? "Start new draft" : "Mash up selected";
    return (
      <div className="row mix-selection">
        <Button
          size="sm"
          variant="outline"
          disabled={ids.every((id) => checked.has(id))}
          onClick={() => {
            anchor.current = null;
            setChecked(new Set([...checked, ...ids]));
          }}
        >
          Select all
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!count}
          onClick={() => {
            anchor.current = null;
            setChecked(new Set());
          }}
        >
          Deselect all
        </Button>
        <span role="status">{count ? count + " selected" : ""}</span>
        {count >= 2 ? (
          <a
            className={buttonVariants({ size: "sm" })}
            href={`/dashboard?${query}`}
          >
            {label}
          </a>
        ) : count === 1 ? (
          <Button size="sm" disabled>
            {label}
          </Button>
        ) : null}
        {count > 20 && (
          <small>
            AI considers up to 20 sources. All selected designs remain available
            for manual edits.
          </small>
        )}
      </div>
    );
  }
  return { checkbox, toolbar, count };
}

export function useWebsiteSelection(items: LibraryItem[], visible = items) {
  const selection = useSelection(items, visible);
  return {
    checkbox: selection.checkbox,
    count: selection.count,
    actions: selection.toolbar(),
  };
}

export function SourcePicker({
  items,
  active,
  restricted,
}: {
  items: LibraryItem[];
  active: LibraryItem[];
  restricted: boolean;
}) {
  const [filter, setFilter] = useState("");
  const shown = items.filter((item) =>
    `${item.name} ${item.url ?? ""}`
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const { checkbox, toolbar } = useSelection(
    items,
    shown,
    restricted ? active.map((item) => item.id) : [],
  );
  return (
    <details className="mix-picker" open={active.length < 2}>
      <summary>
        Choose indexed websites ·{" "}
        {restricted
          ? active.map((item) => item.name).join(", ") || "None available"
          : `All ${items.length} designs`}
      </summary>
      <p>
        Starting a new draft replaces unsaved edits and uses only the selected
        designs.
      </p>
      <input
        type="search"
        className="filter"
        aria-label="Filter mashup sources"
        placeholder="Search by name or URL"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {toolbar()}
      <ul>
        {shown.map((item) => (
          <li key={item.id}>
            {checkbox(item)}
            <Palette colors={item.palette} />
          </li>
        ))}
      </ul>
      {!shown.length && <p>No matching designs</p>}
    </details>
  );
}
