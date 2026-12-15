"use client";

import { Check, Copy, Dices, RotateCcw, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "../button";
import {
  accentSwatches,
  backgroundSwatches,
  builtins,
  presets,
  randomTheme,
  sanitize,
  type CustomTheme,
  type Mode,
} from "./palette";
import {
  setThemeSpeed,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  useThemeSpeed,
} from "./speed";
import {
  applyTheme,
  deleteTheme,
  editTheme,
  effects,
  saveTheme,
  setEffect,
  useSavedThemes,
  useThemeMessage,
  useThemeState,
} from "./store";

export const panelId = "theme-panel";

function Swatch({
  theme,
  active,
  onDelete,
}: {
  theme: CustomTheme;
  active: boolean;
  onDelete?: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="theme-chip"
        aria-pressed={active}
        onClick={() => applyTheme(theme)}
      >
        <i style={{ background: theme.bg }}>
          <b style={{ background: theme.accent }} />
        </i>
        <span>{theme.name}</span>
      </button>
      {onDelete && (
        <button
          type="button"
          className="theme-delete"
          aria-label={`Delete palette ${theme.name}`}
          onClick={onDelete}
        >
          <X />
        </button>
      )}
    </li>
  );
}

/** Presets, a two-color editor and the switch effects, in a popover. */
export function ThemePanel() {
  const { mode, custom, effect } = useThemeState();
  const saved = useSavedThemes();
  const speed = useThemeSpeed();
  const message = useThemeMessage();
  const [filter, setFilter] = useState<"all" | Mode>("all");
  const [note, setNote] = useState("");

  const live = custom ?? builtins.find((theme) => theme.base === mode)!;
  const json = JSON.stringify(
    {
      name: live.name,
      base: live.base,
      accent: live.accent,
      background: live.bg,
    },
    null,
    2,
  );
  const active = (theme: CustomTheme) =>
    theme.id === "light" || theme.id === "dark"
      ? !custom && mode === theme.id
      : custom?.id === theme.id;
  const edit = (patch: Partial<CustomTheme>) =>
    editTheme({ ...live, id: "custom", name: "custom", ...patch });

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const entry = saveTheme(live, String(new FormData(form).get("name") ?? ""));
    if (!entry) return setNote("The palette list is full");
    form.reset();
    editTheme(entry);
    setNote(`Saved ${entry.name}`);
  }

  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    let parsed: CustomTheme | null = null;
    try {
      parsed = sanitize(
        JSON.parse(String(new FormData(form).get("json") ?? "")),
      );
    } catch {
      // Reported below, like any other unusable input.
    }
    if (!parsed) return setNote("That is not a theme JSON");
    form.reset();
    setNote("");
    applyTheme({ ...parsed, id: "custom" });
  }

  return (
    <>
      <div
        id={panelId}
        popover="auto"
        role="dialog"
        aria-label="Theme settings"
        className="theme-panel"
        // A right click here keeps the browser's own menu.
        onContextMenu={(event) => event.stopPropagation()}
      >
        <header>
          <b>Themes</b>
          <Button
            variant="outline"
            size="sm"
            popoverTarget={panelId}
            popoverTargetAction="hide"
            aria-label="Close theme settings"
          >
            <X />
          </Button>
        </header>

        <div className="theme-row" role="group" aria-label="Preset filter">
          {(["all", "dark", "light"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className="theme-chip"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <ul className="theme-grid theme-presets">
          {[...builtins, ...presets]
            .filter((theme) => filter === "all" || theme.base === filter)
            .map((theme) => (
              <Swatch key={theme.id} theme={theme} active={active(theme)} />
            ))}
        </ul>

        {saved.length > 0 && (
          <>
            <h2>My palettes</h2>
            <ul className="theme-grid">
              {saved.map((theme) => (
                <Swatch
                  key={theme.id}
                  theme={theme}
                  active={active(theme)}
                  onDelete={() => deleteTheme(theme.id)}
                />
              ))}
            </ul>
          </>
        )}

        <h2>Custom</h2>
        {(
          [
            ["accent", "Accent", accentSwatches],
            ["bg", "Background", backgroundSwatches[live.base]],
          ] as const
        ).map(([key, label, swatches]) => (
          <div key={key} className="theme-color">
            <label>
              <span>{label}</span>
              <code>{live[key]}</code>
              <input
                type="color"
                value={live[key]}
                onChange={(event) => edit({ [key]: event.target.value })}
              />
            </label>
            <div className="theme-row">
              {swatches.map((color) => (
                <button
                  key={color}
                  type="button"
                  className="theme-dot"
                  style={{ background: color }}
                  aria-label={`Set ${label.toLowerCase()} to ${color}`}
                  aria-pressed={live[key] === color}
                  onClick={() => edit({ [key]: color })}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="theme-row">
          <Button
            variant="outline"
            size="sm"
            onClick={() => applyTheme(randomTheme(live.base))}
          >
            <Dices /> Random
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(json);
                setNote("Copied the theme JSON");
              } catch {
                setNote("Copy failed");
              }
            }}
          >
            <Copy /> Copy JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!custom}
            onClick={() => applyTheme(null)}
          >
            <RotateCcw /> Reset
          </Button>
        </div>
        <form className="theme-row" onSubmit={save}>
          <input
            name="name"
            maxLength={24}
            placeholder="Palette name"
            aria-label="Palette name"
          />
          <Button type="submit" variant="outline" size="sm">
            <Check /> Save
          </Button>
        </form>
        <details>
          <summary>Import JSON</summary>
          <form onSubmit={load}>
            <textarea
              name="json"
              rows={4}
              spellCheck={false}
              aria-label="Theme JSON"
              placeholder={json}
            />
            <Button type="submit" variant="outline" size="sm">
              Apply
            </Button>
          </form>
        </details>
        <p role="status">{note}</p>

        <h2>Transition</h2>
        <div className="theme-grid" role="group" aria-label="Transition style">
          {effects.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="theme-chip"
              aria-pressed={effect === id}
              onClick={() => setEffect(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="theme-speed">
          <span>Speed</span>
          <input
            type="range"
            min={SPEED_MIN}
            max={SPEED_MAX}
            step={SPEED_STEP}
            value={speed}
            onChange={(event) => setThemeSpeed(Number(event.target.value))}
          />
          <output>{speed.toFixed(2)}×</output>
        </label>
      </div>
      <p className="theme-toast" aria-live="polite">
        {message && <code>❯ {message}</code>}
      </p>
    </>
  );
}
