import { useSyncExternalStore } from "react";

/**
 * Global speed for theme-switch transitions.
 * Every effect's base duration is multiplied by BASE_SLOWDOWN (so the default feels
 * calmer than the raw timings) and then divided by the user's speed (0.5x - 4x, default 2x).
 */
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 4;
export const SPEED_STEP = 0.25;
export const SPEED_DEFAULT = 2;
const BASE_SLOWDOWN = 1.35;
const KEY = "stylenome-theme-speed";

const clampSpeed = (v: number) =>
  Math.min(
    SPEED_MAX,
    Math.max(SPEED_MIN, Math.round(v / SPEED_STEP) * SPEED_STEP),
  );

let speed = SPEED_DEFAULT;
try {
  const saved =
    typeof window !== "undefined"
      ? Number(window.localStorage.getItem(KEY))
      : NaN;
  if (Number.isFinite(saved) && saved > 0) speed = clampSpeed(saved);
} catch {
  // ignore storage errors
}
const listeners = new Set<() => void>();

/** Scale a base duration (ms) by the default slowdown and the user's speed. */
export function fxMs(ms: number): number {
  return Math.round((ms * BASE_SLOWDOWN) / speed);
}

export function setThemeSpeed(next: number) {
  const v = clampSpeed(next);
  if (v === speed) return;
  speed = v;
  try {
    window.localStorage.setItem(KEY, String(v));
  } catch {
    // ignore storage errors
  }
  for (const l of listeners) l();
}

export function useThemeSpeed(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => speed,
    () => SPEED_DEFAULT,
  );
}
