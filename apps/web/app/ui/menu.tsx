"use client";

import { Check, Copy, type LucideIcon } from "lucide-react";
import {
  Fragment,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";

export interface MenuHandle {
  open: (x: number, y: number) => void;
  close: () => void;
}

export function Menu({
  ref,
  label,
  children,
}: {
  ref: Ref<MenuHandle>;
  label: string;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement>(null);
  // Each opening remounts the items, so none keeps state from the last one.
  const [opening, setOpening] = useState(0);
  const close = () => menu.current?.hidePopover();

  useImperativeHandle(ref, () => ({
    close: () => menu.current?.hidePopover(),
    open: (x, y) => {
      const popover = menu.current!;
      if (!popover.contains(document.activeElement))
        opener.current = document.activeElement as HTMLElement | null;
      flushSync(() => setOpening((count) => count + 1));
      popover.showPopover();
      const fit = (at: number, size: number, limit: number) =>
        Math.max(8, Math.min(at, limit - size - 8));
      const { clientWidth, clientHeight } = document.documentElement;
      if (!x && !y && opener.current) {
        const anchor = opener.current.getBoundingClientRect();
        x = anchor.left;
        y = anchor.bottom;
      }
      const left = fit(x, popover.offsetWidth, clientWidth);
      const top = fit(y, popover.offsetHeight, clientHeight);
      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      popover.style.transformOrigin = `${x - left}px ${y - top}px`;
      popover.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    },
  }));

  useEffect(() => {
    const popover = menu.current!;
    const hide = () => popover.hidePopover();
    const press = (event: PointerEvent) => {
      if (!popover.contains(event.target as Node)) hide();
    };
    // No menu of the browser's on top of this one.
    const block = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("pointerdown", press, true);
    popover.addEventListener("contextmenu", block);
    window.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("resize", hide);
    window.addEventListener("popstate", hide);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      popover.removeEventListener("contextmenu", block);
      window.removeEventListener("scroll", hide);
      window.removeEventListener("resize", hide);
      window.removeEventListener("popstate", hide);
    };
  }, []);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      close();
      opener.current?.focus();
      return;
    }
    // A form inside the menu keeps its own Tab, Home, End and arrows.
    if ((event.target as Element).closest("form")) return;
    if (event.key === "Tab") return close();
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: (at - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    // Manual, so releasing the right button never dismisses it on macOS or Linux.
    <div
      ref={menu}
      popover="manual"
      role="menu"
      aria-label={label}
      className="context-menu"
      onKeyDown={move}
    >
      <Fragment key={opening}>{children}</Fragment>
    </div>
  );
}

/** Stays open after copying, to say whether it worked. */
export function CopyItem({
  label,
  text,
  icon: Icon = Copy,
}: {
  label: string;
  text: () => string | Promise<string>;
  icon?: LucideIcon;
}) {
  const [copied, setCopied] = useState<boolean>();
  return (
    <button
      type="button"
      role="menuitem"
      onClick={async () => {
        // Without a secure context there is no clipboard at all. Safari copies
        // only during the press, so text that comes later goes in as a promise.
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ "text/plain": text() }),
          ]);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Icon aria-hidden="true" />}
      <span aria-live="polite">
        {copied === undefined ? label : copied ? "Copied" : "Copy failed"}
      </span>
    </button>
  );
}
