"use client";

import {
  ArrowUp,
  Download,
  Home,
  LayoutGrid,
  Link2,
  ScanSearch,
  SquareArrowOutUpRight,
  SunMoon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CopyItem, Menu, type MenuHandle } from "./menu";
import { loadEffects, switchTheme } from "./themes/store";

// The browser's own menu does more for these, such as pasting or saving.
const native =
  "input:not([type=checkbox], [type=radio]), textarea, video, audio, [contenteditable]";

/** Page actions at the pointer, in place of the browser's right-click menu. */
export function ContextMenu() {
  const menu = useRef<MenuHandle>(null);
  const point = useRef({ x: 0, y: 0 });
  const [brandKit, setBrandKit] = useState<string>();
  const [link, setLink] = useState<string>();

  useEffect(() => {
    // Read on press, because macOS selects a word before the menu event.
    let selected: boolean | undefined;
    const hasSelection = () => window.getSelection()?.isCollapsed === false;

    const press = (event: PointerEvent) => {
      selected = event.button === 2 ? hasSelection() : undefined;
    };
    const open = (event: MouseEvent) => {
      const pressed = selected;
      selected = undefined;
      // Shift with a right click always reaches the browser's menu.
      if (
        event.defaultPrevented ||
        (event.shiftKey && pressed !== undefined) ||
        (pressed ?? hasSelection()) ||
        (event.target as Element).closest(native)
      )
        return menu.current?.close();
      event.preventDefault();
      void loadEffects();
      point.current = { x: event.clientX, y: event.clientY };
      const anchor = (event.target as Element).closest("a[href]");
      // The design header lives in a separate Astro island.
      const kit = document.querySelector<HTMLAnchorElement>(
        "a#download-brand-kit",
      );
      flushSync(() => {
        setLink((anchor as HTMLAnchorElement | null)?.href);
        setBrandKit(kit?.href);
      });
      menu.current?.open(event.clientX, event.clientY);
    };

    document.addEventListener("pointerdown", press, true);
    document.addEventListener("contextmenu", open);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("contextmenu", open);
    };
  }, []);

  const close = () => menu.current?.close();

  return (
    <Menu ref={menu} label="Page actions">
      {link && (
        <>
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            onClick={close}
          >
            <SquareArrowOutUpRight aria-hidden="true" /> Open link in new tab
          </a>
          <CopyItem label="Copy link" icon={Link2} text={() => link} />
          <hr />
        </>
      )}
      {brandKit && (
        <>
          <a href={brandKit} role="menuitem" onClick={close}>
            <Download aria-hidden /> Download brand kit
          </a>
          <hr />
        </>
      )}
      <a href="/" role="menuitem" onClick={close}>
        <Home aria-hidden="true" /> Home
      </a>
      <a href="/scan" role="menuitem" onClick={close}>
        <ScanSearch aria-hidden="true" /> Scan a website
      </a>
      <a href="/dashboard" role="menuitem" onClick={close}>
        <LayoutGrid aria-hidden="true" /> Your designs
      </a>
      <hr />
      {!link && (
        <CopyItem
          label="Copy page link"
          icon={Link2}
          text={() => location.href}
        />
      )}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          close();
          switchTheme(point.current.x, point.current.y);
        }}
      >
        <SunMoon aria-hidden="true" /> Switch theme
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          close();
          window.scrollTo({ top: 0 });
        }}
      >
        <ArrowUp aria-hidden="true" /> Back to top
      </button>
    </Menu>
  );
}
