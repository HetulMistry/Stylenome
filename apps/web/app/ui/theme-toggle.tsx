"use client";

import { Moon, Palette, Sun } from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "./button";
import { panelId, ThemePanel } from "./themes/panel";
import { loadEffects, switchTheme, useThemeState } from "./themes/store";

export function ThemeToggle() {
  const { mode } = useThemeState();

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    // Effects that spread out start from the button that asked for them.
    const box = event.currentTarget.getBoundingClientRect();
    switchTheme(box.left + box.width / 2, box.top + box.height / 2);
  }

  const label = `Switch to ${mode === "dark" ? "light" : "dark"} theme`;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="theme-toggle"
        onClick={toggle}
        onPointerEnter={loadEffects}
        onFocus={loadEffects}
        aria-label={label}
        title={`${label} (saved in this browser)`}
      >
        <Sun className="sun" aria-hidden="true" />
        <Moon className="moon" aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="theme-palette"
        popoverTarget={panelId}
        onClick={loadEffects}
        aria-label="Customize theme"
        title="Customize theme"
      >
        <Palette aria-hidden="true" />
      </Button>
      <ThemePanel />
    </>
  );
}
