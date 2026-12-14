"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore, type MouseEvent } from "react";
import { Button } from "./button";
import { themeKey } from "./theme-script";

type Theme = "light" | "dark";

const current = (): Theme =>
  document.documentElement.dataset.theme === "dark" ? "dark" : "light";

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function stored() {
  try {
    return localStorage.getItem(themeKey);
  } catch {
    return null;
  }
}

/** Flips the theme, spreading the new one out from the given point. */
export function switchTheme(x: number, y: number) {
  const next: Theme = current() === "dark" ? "light" : "dark";
  const swap = () => {
    apply(next);
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      // Private browsing can disable storage. The choice lasts for the page.
    }
  };
  if (
    !document.startViewTransition ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    swap();
    return;
  }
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

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, current, () => "light");

  // Follow the system and other tabs until this browser has its own choice.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const saved = stored();
      apply(
        saved === "dark" || saved === "light"
          ? saved
          : media.matches
            ? "dark"
            : "light",
      );
    };
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    // The new theme spreads out from the button that asked for it.
    const box = event.currentTarget.getBoundingClientRect();
    switchTheme(box.left + box.width / 2, box.top + box.height / 2);
  }

  const label = `Switch to ${theme === "dark" ? "light" : "dark"} theme`;
  return (
    <Button
      variant="outline"
      size="sm"
      className="theme-toggle"
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      <Sun className="sun" aria-hidden="true" />
      <Moon className="moon" aria-hidden="true" />
    </Button>
  );
}
