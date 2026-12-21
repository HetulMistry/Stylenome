"use client";

import { useSyncExternalStore } from "react";
import { customKey, themeKey } from "../theme-script";
import type { CinemaSide } from "./cinema";
import {
  builtins,
  sanitize,
  slug,
  tokens,
  type CustomTheme,
  type Mode,
} from "./palette";

export const effects = [
  ["merge", "Git merge"],
  ["sweep", "Diff sweep"],
  ["ripple", "Ripple"],
  ["crt", "CRT reboot"],
  ["glitch", "Glitch"],
  ["warp", "Hyperspace"],
  ["matrix", "Matrix rain"],
  ["shuffle", "Shuffle"],
] as const;
export type Effect = (typeof effects)[number][0];
type Played = Exclude<Effect, "shuffle">;

const effectKey = "stylenome-theme-fx";
const savedKey = "stylenome-saved-themes";
const maxSaved = 12;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  listeners.add(listener);
  // The system setting and other tabs can change the theme too.
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const sync = () => {
    snapshot = null;
    saved = null;
    paint();
    listener();
  };
  media.addEventListener("change", sync);
  window.addEventListener("storage", sync);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", sync);
    window.removeEventListener("storage", sync);
  };
}

function read(key: string): unknown {
  try {
    const value = localStorage.getItem(key);
    return value && /^[[{]/.test(value) ? JSON.parse(value) : value;
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private browsing can disable storage. The choice lasts for the page.
  }
}

interface State {
  mode: Mode;
  custom: CustomTheme | null;
  effect: Effect;
}
const serverState: State = { mode: "light", custom: null, effect: "merge" };
let snapshot: State | null = null;

function state(): State {
  if (snapshot) return snapshot;
  const custom = sanitize(read(customKey));
  const stored = read(themeKey);
  const effect = read(effectKey);
  const system = window.matchMedia("(prefers-color-scheme: dark)").matches;
  snapshot = {
    custom,
    mode:
      custom?.base ??
      (stored === "light" || stored === "dark"
        ? stored
        : system
          ? "dark"
          : "light"),
    effect: effects.some(([id]) => id === effect)
      ? (effect as Effect)
      : "merge",
  };
  return snapshot;
}

/** Puts the current theme on the page. */
function paint() {
  const { mode, custom } = state();
  const root = document.documentElement;
  const vars = custom ? tokens(custom) : {};
  for (const name of Object.keys(tokens(builtins[0]!)))
    root.style.removeProperty(name);
  for (const [name, value] of Object.entries(vars))
    root.style.setProperty(name, value);
  if (custom) root.dataset.custom = custom.id;
  else delete root.dataset.custom;
  root.dataset.theme = mode;
}

function commit(mode: Mode, custom: CustomTheme | null) {
  snapshot = { ...state(), mode, custom };
  write(themeKey, mode);
  write(
    customKey,
    custom ? JSON.stringify({ ...custom, vars: tokens(custom) }) : null,
  );
  paint();
  emit();
}

export function useThemeState() {
  return useSyncExternalStore(subscribe, state, () => serverState);
}

export function setEffect(effect: Effect) {
  snapshot = { ...state(), effect };
  write(effectKey, effect);
  emit();
}

/* A terminal style line that says what just changed. */
let message = "";
export function useThemeMessage() {
  return useSyncExternalStore(
    subscribe,
    () => message,
    () => "",
  );
}
let clear: ReturnType<typeof setTimeout>;
function announce(text: string) {
  message = text;
  clearTimeout(clear);
  clear = setTimeout(() => {
    message = "";
    emit();
  }, 2400);
  emit();
}

const commands: Record<Played, (name: string) => string> = {
  merge: (name) => `git merge theme/${name}`,
  sweep: (name) => `theme --set ${name}`,
  ripple: (name) => `theme --set ${name}`,
  crt: (name) => `sudo reboot --theme ${name}`,
  glitch: (name) => `fsck theme --repair ${name}`,
  warp: (name) => `theme --jump ${name}`,
  matrix: (name) => `theme --load ${name}`,
};

/** The new theme spreads out from where it was asked for. */
function playRipple(swap: () => void, x: number, y: number) {
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );
  document
    .startViewTransition(swap)
    .ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0 at ${x}px ${y}px)`,
            `circle(${radius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 620,
          easing: "cubic-bezier(.65, 0, .35, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );
    })
    .catch(() => {});
}

export interface Point {
  x: number;
  y: number;
}

type Players = typeof import("./players");
let players: Players | null = null;
let loading: Promise<void> | undefined;

/** Fetches the animated switches. They are not needed to show a page. */
export function loadEffects() {
  loading ??= import("./players").then(
    (loaded) => {
      players = loaded;
    },
    () => {
      // Offline or an old page after an update: switch without an effect.
      loading = undefined;
    },
  );
  return loading;
}

const plain = () =>
  !document.startViewTransition ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Runs a switch once its effect is there, reading the theme only then. */
function withEffects(change: () => void) {
  if (players || plain() || state().effect === "ripple") change();
  else void loadEffects().then(change);
}

function run(mode: Mode, custom: CustomTheme | null, at?: Point) {
  const current = state();
  const played = effects
    .map(([id]) => id)
    .filter((id): id is Played => id !== "shuffle");
  const effect =
    current.effect === "shuffle"
      ? played[Math.floor(Math.random() * played.length)]!
      : current.effect;
  const side = (base: Mode, theme: CustomTheme | null): CinemaSide => {
    const shown = theme ?? builtins.find((item) => item.base === base)!;
    return {
      mode: base,
      name: slug(shown.name),
      bg: shown.bg,
      accent: shown.accent,
    };
  };
  const from = side(current.mode, current.custom);
  const to = side(mode, custom);
  announce(commands[effect](to.name));

  const swap = () => commit(mode, custom);
  // A second transition would cut off the one that is still playing.
  const playing = !!document.querySelector(
    '[style*="view-transition-name: theme-fx"]',
  );
  if (playing || plain()) return swap();
  const point = at ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  if (effect === "ripple") return playRipple(swap, point.x, point.y);
  if (!players) return swap();
  if (effect === "sweep")
    return players.playThemeCinema(swap, from, to, mode === "light");
  const play = {
    merge: players.playThemeMerge,
    crt: players.playCrt,
    glitch: players.playGlitch,
    warp: players.playWarp,
    matrix: players.playMatrix,
  }[effect];
  play(swap, from, to);
}

/** Flips between plain light and dark. */
export function switchTheme(x: number, y: number) {
  withEffects(() =>
    run(state().mode === "dark" ? "light" : "dark", null, { x, y }),
  );
}

/** Shows a preset or custom palette, or the plain theme for "light" and "dark". */
export function applyTheme(theme: CustomTheme | null, at?: Point) {
  withEffects(() => {
    if (theme?.id === "light" || theme?.id === "dark") run(theme.id, null, at);
    else run(theme?.base ?? state().mode, theme, at);
  });
}

/** Repaints at once, for dragging a color picker. */
export function editTheme(theme: CustomTheme) {
  const clean = sanitize(theme);
  if (clean) commit(clean.base, clean);
}

let saved: CustomTheme[] | null = null;
const none: CustomTheme[] = [];
function savedThemes() {
  if (!saved) {
    const raw = read(savedKey);
    saved = Array.isArray(raw)
      ? raw
          .map(sanitize)
          .filter((theme): theme is CustomTheme => !!theme)
          .slice(0, maxSaved)
      : [];
  }
  return saved;
}
export function useSavedThemes() {
  return useSyncExternalStore(subscribe, savedThemes, () => none);
}
function commitSaved(next: CustomTheme[]) {
  saved = next;
  write(savedKey, JSON.stringify(next));
  emit();
}

/** Keeps a palette under a name. Returns null when the list is full. */
export function saveTheme(theme: CustomTheme, name: string) {
  const title = name.trim().slice(0, 24) || "My palette";
  const entry = sanitize({ ...theme, name: title, id: `user-${slug(title)}` });
  const rest = savedThemes().filter(({ id }) => id !== entry?.id);
  if (!entry || rest.length >= maxSaved) return null;
  commitSaved([...rest, entry]);
  return entry;
}

export function deleteTheme(id: string) {
  commitSaved(savedThemes().filter((theme) => theme.id !== id));
}
