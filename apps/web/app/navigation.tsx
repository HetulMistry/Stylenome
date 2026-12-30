"use client";

import { ArrowUpRight, Menu, X } from "lucide-react";
import { useRef, useState } from "react";

export function Navigation({ docs }: { docs: string }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <nav
      aria-label="Main"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={toggle}
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="menu"
        aria-label={open ? "Close navigation" : "Open navigation"}
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <div id="menu" data-open={open}>
        <a onClick={() => setOpen(false)} href="/scan">
          Scan a website
        </a>
        <a onClick={() => setOpen(false)} href="#sample">
          Sample report
        </a>
        <a onClick={() => setOpen(false)} href="#how-it-works">
          How it works
        </a>
        <a onClick={() => setOpen(false)} href="/guides/">
          Guides
        </a>
        <a onClick={() => setOpen(false)} href={docs}>
          Docs <ArrowUpRight />
        </a>
      </div>
    </nav>
  );
}
