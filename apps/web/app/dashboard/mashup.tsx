"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  LibraryItem,
  MashupRequest,
  MashupDirection,
  MashupPreview,
  MashupSuggestion,
} from "@stylenome/api-client";
import { Directions, composePreview } from "./mashup-directions";
import { memo, useEffect, useCallback, useRef, useState } from "react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { Palette } from "./shared";
import { SourcePicker } from "./mashup-selection";
import { Sample } from "./mashup-preview";
import { ownTheme, PagePreview, type PageTheme } from "./page-preview";

const aspects = [
  ["color", "Color"],
  ["typography", "Typography"],
  ["spacing", "Spacing and layout"],
  ["shape", "Corners and depth"],
  ["components", "Components"],
  ["motion", "Motion"],
  ["responsive", "Responsive behavior"],
  ["voice", "Content voice"],
] as const;

export function Mashup({ items }: { items: LibraryItem[] }) {
  const [sources] = useState(
    () => new Set(new URLSearchParams(window.location.search).getAll("source")),
  );
  if (items.length < 2)
    return (
      <p className="empty">Scan at least two websites to mix their designs</p>
    );
  const active = sources.size
    ? items.filter((item) => sources.has(item.id))
    : items;
  const missing = active.length < sources.size;
  return (
    <>
      <SourcePicker
        items={items}
        active={active}
        restricted={sources.size > 0}
      />
      {missing && (
        <p role="alert">
          Some selected designs are unavailable. Choose your sources again.
        </p>
      )}
      {!missing && active.length >= 2 && <Editor items={active} />}
    </>
  );
}

function Editor({ items }: { items: LibraryItem[] }) {
  const client = useQueryClient();
  const [{ draft, previous }, setHistory] = useState<{
    draft: MashupRequest;
    previous?: MashupRequest;
  }>(() => ({
    draft: {
      name: "New mashup",
      sources: Object.fromEntries(
        aspects.map(([key], i) => [key, items[i % items.length]!.id]),
      ) as MashupRequest["sources"],
      hueShift: 0,
    },
  }));
  const [prompt, setPrompt] = useState("");
  const [reason, setReason] = useState("");
  const [offer, setOffer] = useState<MashupSuggestion>();

  const [compare, setCompare] = useState(false);
  const revision = useRef(0);
  const [stale, setStale] = useState(false);
  const started = useRef(false);
  const shown = offer && !compare ? offer.draft : draft;
  const [choices, setChoices] = useState<MashupDirection[]>([]);
  const [notice, setNotice] = useState<string>();
  const ids = items.map((item) => item.id);
  const preview = useQuery({
    queryKey: [
      "mashup-sources",
      items.map((item) => [item.id, item.palette, item.font]),
    ],
    queryFn: async () => {
      const tokens: Record<string, MashupPreview> = {};
      for (let i = 0; i < ids.length; i += 100)
        Object.assign(tokens, await api.mashupSources(ids.slice(i, i + 100)));
      return tokens;
    },
    retry: false,
    gcTime: 30000,
  });
  const data = preview.data && composePreview(preview.data, shown);
  const own = ownTheme(data?.colors.background);
  const [picked, setPicked] = useState<PageTheme>();
  const theme = picked ?? own;
  const [settled, setSettled] = useState(shown);
  // The page reloads for every change, so wait until a slider rests.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(shown), 350);
    return () => clearTimeout(timer);
  }, [shown]);
  const page = useQuery({
    // The page holds both themes, so switching needs no new one.
    queryKey: ["mashup-page", { ...settled, name: "Mashup" }],
    queryFn: () => api.mashupPage({ ...settled, name: "Mashup" }, theme),
    enabled: Boolean(preview.data),
    placeholderData: (previous) => previous,
    retry: false,
    gcTime: 30000,
  });
  const dragging = useRef<MashupRequest | null>(null);
  function update(next: MashupRequest, explanation = "") {
    revision.current++;
    setStale(false);
    setHistory({ previous: dragging.current ?? draft, draft: next });
    setOffer(undefined);
    setCompare(false);
    setReason(explanation);
  }
  const changeSource = useCallback(
    (key: keyof MashupRequest["sources"], value: string) => {
      revision.current++;
      setStale(false);
      setReason("");
      setHistory(({ draft }) => ({
        previous: draft,
        draft: { ...draft, sources: { ...draft.sources, [key]: value } },
      }));
    },
    [],
  );
  const choose = useCallback((choice: MashupDirection) => {
    setOffer(choice);
    setCompare(false);
    setStale(false);
  }, []);
  const ai = useMutation({
    mutationFn: ({
      mode,
    }: {
      mode: "initial" | "suggest" | "edit";
      at: number;
    }) =>
      api.suggestMashup({
        mode,
        draft: { ...draft, name: draft.name.trim() || "New mashup" },
        candidates: [
          ...new Set([
            ...Object.values(draft.sources),
            ...items.map((item) => item.id),
          ]),
        ].slice(0, 20),
        prompt: mode === "initial" ? "" : prompt.trim(),
      }),
    onSuccess: (result, { mode, at }) => {
      if (result.directions) {
        setChoices(result.directions);
        setNotice(result.notice);
      }
      if (at !== revision.current) {
        setStale(true);
        return;
      }
      setStale(false);
      const first = result.directions?.[0] ?? result;
      if (mode === "initial") update(first.draft, first.reason);
      else {
        const presets =
          mode === "suggest" &&
          result.directions?.every((d) => d.origin === "preset");
        setOffer(presets ? undefined : first);
        setCompare(false);
      }
    },
  });
  const ask = ai.mutate;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    ask({ mode: "initial", at: 0 });
  }, [ask]);
  const create = useMutation({
    mutationFn: () =>
      api.createMashup({ ...draft, name: draft.name.trim() || "New mashup" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["library"] }),
  });

  const busy = ai.isPending || create.isPending;

  return (
    <section className="mashup" aria-label="Mashup editor">
      <div className="mix-gallery" hidden={!choices.length && !ai.isPending}>
        <div className="mix-row">
          <strong>Design directions</strong>
          <span role="status">
            {ai.isPending && ai.variables.mode !== "edit"
              ? "Preparing five directions…"
              : choices.length
                ? (notice ?? "Select a design to preview it.")
                : ""}
          </span>
        </div>
        {!choices.length && ai.isPending && (
          <div className="mix-options" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((i) => (
              <span className="mix-loading" key={i} />
            ))}
          </div>
        )}
        {preview.data && choices.length > 0 && (
          <Directions
            choices={choices}
            tokens={preview.data}
            selected={choices.findIndex((choice) => choice.draft === shown)}
            disabled={busy}
            choose={choose}
          />
        )}
      </div>
      <div className="mix-tools">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !offer && prompt.trim())
              ask({ mode: "edit", at: revision.current });
          }}
        >
          <label htmlFor="mix-prompt">Edit with AI</label>
          <textarea
            id="mix-prompt"
            rows={2}
            maxLength={1000}
            value={prompt}
            disabled={!!offer || (busy && ai.variables?.mode === "edit")}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Try a warmer accent and square corners. Keep the typography."
          />
          <div className="mix-row">
            <Button
              size="sm"
              type="submit"
              disabled={busy || !!offer || !prompt.trim()}
            >
              Preview edit
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !!offer}
              onClick={() => ask({ mode: "suggest", at: revision.current })}
            >
              Suggest 5 designs
            </Button>
          </div>
        </form>
        <div role="status">
          {ai.isPending
            ? "AI is mixing your designs…"
            : ai.error
              ? (offer?.reason ?? explain(ai.error))
              : stale
                ? "The draft changed while AI was working. Your edits are intact."
                : offer?.reason || reason}
        </div>
        {offer && (
          <div className="mix-row">
            <Button
              size="sm"
              onClick={() => {
                update(offer.draft, offer.reason);
                if (ai.variables?.mode === "edit") setPrompt("");
              }}
            >
              Apply
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCompare(!compare)}
            >
              {compare ? "Show suggestion" : "Show original"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setOffer(undefined);
                setCompare(false);
              }}
            >
              Discard
            </Button>
          </div>
        )}
        <fieldset
          disabled={!!offer || create.isPending}
          inert={!!offer || create.isPending}
        >
          <legend>Design sources</legend>
          <label htmlFor="mashup-name">Name</label>
          <input
            id="mashup-name"
            value={shown.name}
            maxLength={100}
            placeholder="New mashup"
            onChange={(e) => update({ ...draft, name: e.target.value })}
          />
          <Sources
            items={items}
            sources={shown.sources}
            change={changeSource}
          />
        </fieldset>
        <fieldset disabled={!!offer || create.isPending}>
          <legend>Fine-tune</legend>
          {data && (
            <section
              className="mix-monitor"
              aria-hidden="true"
              style={{
                background: data.colors.background ?? "#fff",
                color: data.colors.text ?? "#171717",
                fontFamily: data.heading,
                gap: Math.min(64, data.gap),
              }}
            >
              <strong>Aa</strong>
              <span
                key={data.duration}
                style={{
                  background:
                    data.colors.accent ?? data.colors.text ?? "#171717",
                  borderRadius: data.radius,
                  animationDuration: data.duration + "ms",
                }}
              />
            </section>
          )}
          <div>
            <label htmlFor="own-accent">
              <input
                id="own-accent"
                type="checkbox"
                checked={!!shown.accent}
                onChange={(e) =>
                  update({
                    ...draft,
                    accent: e.target.checked
                      ? (data?.colors.accent ?? "#2f5bd0")
                      : undefined,
                  })
                }
              />
              Custom accent
            </label>
            <input
              type="color"
              aria-label="Accent color"
              value={shown.accent ?? data?.colors.accent ?? "#2f5bd0"}
              disabled={!shown.accent}
              onChange={(e) => update({ ...draft, accent: e.target.value })}
            />
            <output>{shown.accent}</output>
          </div>
          {(
            [
              ["hueShift", "Hue shift", -180, 180, "°"],
              ["radius", "Corners", 0, 48, "px"],
              ["gap", "Spacing", 0, 64, "px"],
              ["duration", "Motion", 0, 1200, "ms"],
            ] as const
          ).map(([key, label, min, max, unit]) => {
            const value =
              shown[key] ?? (key === "hueShift" ? 0 : (data?.[key] ?? 0));
            return (
              <div key={key}>
                <label htmlFor={"mix-" + key}>{label}</label>
                <input
                  type="range"
                  onPointerDown={(e) => {
                    dragging.current = draft;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onLostPointerCapture={() => {
                    dragging.current = null;
                  }}
                  id={"mix-" + key}
                  min={min}
                  max={max}
                  value={Math.min(max, value)}
                  onChange={(e) =>
                    update({ ...draft, [key]: Number(e.target.value) })
                  }
                />
                <output htmlFor={"mix-" + key}>
                  {value === 9999 ? "Pill" : Math.round(value) + unit}
                </output>
              </div>
            );
          })}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              update({ name: draft.name, sources: draft.sources, hueShift: 0 })
            }
          >
            Reset overrides
          </Button>
        </fieldset>
      </div>
      <aside className="mix-stage">
        <div className="mix-row">
          <strong>
            {offer && !compare ? "Suggested design" : "Live preview"}
          </strong>
          {preview.isFetching && <small role="status">Updating…</small>}
        </div>
        {preview.error ? (
          <p role="alert">{explain(preview.error)}</p>
        ) : (
          data && (
            <>
              {page.data && (
                <PagePreview
                  page={{ srcDoc: page.data.html }}
                  own={own}
                  dark={Boolean(data.dark)}
                  theme={theme}
                  setTheme={setPicked}
                />
              )}
              {page.error && <p role="alert">{explain(page.error)}</p>}
              <Sample data={data} name={shown.name} dark={theme === "dark"} />
            </>
          )
        )}
        <div className="mix-row">
          <Button
            disabled={
              !!offer ||
              create.isPending ||
              !data ||
              !!preview.error ||
              preview.isFetching
            }
            onClick={() =>
              // Callbacks passed here are skipped if the visitor has left this tab.
              create.mutate(undefined, {
                onSuccess: (item) =>
                  window.location.assign(`/dashboard/${item.id}`),
              })
            }
          >
            {create.isPending ? "Saving…" : "Create mashup"}
          </Button>
          <Button
            variant="outline"
            disabled={!previous || !!offer || create.isPending}
            onClick={() => previous && update(previous)}
          >
            Undo / redo
          </Button>
        </div>
        {create.error && <p role="alert">{explain(create.error)}</p>}
      </aside>
    </section>
  );
}

const Sources = memo(function Sources({
  items,
  sources,
  change,
}: {
  items: LibraryItem[];
  sources: MashupRequest["sources"];
  change: (key: keyof MashupRequest["sources"], value: string) => void;
}) {
  const options = items.map((item) => ({ value: item.id, label: item.name }));
  return (
    <>
      {aspects.map(([key, label]) => {
        const source = items.find((item) => item.id === sources[key]);
        return (
          <div key={key}>
            <label htmlFor={"source-" + key}>{label}</label>
            <Select
              id={"source-" + key}
              value={sources[key]}
              onChange={(value) => change(key, value)}
              options={options}
            />
            {source && <Palette colors={[...new Set(source.palette)]} />}
          </div>
        );
      })}
    </>
  );
});
