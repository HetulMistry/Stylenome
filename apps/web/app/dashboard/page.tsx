import {
  Bookmark,
  History,
  Layers,
  Library,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Providers } from "../providers";
import { ThemeToggle } from "../ui/theme-toggle";
import { Button } from "../ui/button";
import { BrandMark, Wordmark } from "../wordmark";
import { Dashboard, type Tab } from "./dashboard";
import { AccountBar } from "./session";

const tabs = [
  ["history", "Scan history", History],
  ["library", "Library", Library],
  ["bookmarks", "Bookmarks", Bookmark],
  ["mashup", "Mashup", Layers],
] as const satisfies readonly [Tab, string, typeof History][];

export default function DashboardPage({
  tab: requested,
}: {
  tab: string | undefined;
}) {
  const [tab, title] = tabs.find(([key]) => key === requested) ?? tabs[0];
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const settleFrame = useRef<number | null>(null);
  useEffect(() => {
    setCollapsed(
      document.documentElement.hasAttribute("data-sidebar-collapsed"),
    );
    return () => {
      if (settleFrame.current !== null) {
        cancelAnimationFrame(settleFrame.current);
      }
      document.documentElement.removeAttribute("data-sidebar-settling");
    };
  }, []);
  function toggleSidebar() {
    const root = document.documentElement;
    if (settleFrame.current !== null) {
      cancelAnimationFrame(settleFrame.current);
      settleFrame.current = null;
    }
    const next = !root.hasAttribute("data-sidebar-collapsed");
    if (next) {
      // Suppress the hover crossfade until layout clears stale :hover.
      root.setAttribute("data-sidebar-settling", "");
      root.setAttribute("data-sidebar-collapsed", "");
      settleFrame.current = requestAnimationFrame(() => {
        settleFrame.current = requestAnimationFrame(() => {
          settleFrame.current = null;
          root.removeAttribute("data-sidebar-settling");
        });
      });
    } else {
      root.removeAttribute("data-sidebar-settling");
      root.removeAttribute("data-sidebar-collapsed");
    }
    setCollapsed(next);
    try {
      localStorage.setItem(
        "stylenome.sidebar",
        next ? "collapsed" : "expanded",
      );
    } catch {
      // Keep the current layout even when preferences cannot be saved.
    }
  }
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <Providers>
      <div className="dashboard-shell">
        <aside
          className="dashboard-sidebar"
          data-open={open}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              open &&
              !event.defaultPrevented &&
              !event.currentTarget.querySelector(":popover-open")
            ) {
              setOpen(false);
              menu.current?.focus();
            }
          }}
        >
          <div className="sidebar-brand">
            <Wordmark href="/" />
            <Button
              size="sm"
              variant="outline"
              className="rail-toggle"
              aria-label={toggleLabel}
              title={toggleLabel}
              aria-expanded={!collapsed}
              aria-controls="workspace-nav"
              onClick={toggleSidebar}
            >
              <BrandMark />
              <PanelLeftOpen className="rail-expand" aria-hidden />
              <PanelLeftClose className="rail-collapse" aria-hidden />
            </Button>
            <button
              type="button"
              ref={menu}
              className="mobile-nav-toggle"
              aria-label={open ? "Close navigation" : "Open navigation"}
              aria-controls="workspace-nav"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? <X aria-hidden /> : <Menu aria-hidden />}
            </button>
          </div>
          <nav id="workspace-nav" aria-label="Dashboard">
            {tabs.map(([key, label, Icon]) => (
              <a
                key={key}
                href={`/dashboard?tab=${key}`}
                aria-label={label}
                title={label}
                aria-current={tab === key ? "page" : undefined}
              >
                <Icon aria-hidden />
                <span>{label}</span>
              </a>
            ))}
          </nav>
          <div className="sidebar-tools masthead">
            <span>Appearance</span>
            <ThemeToggle />
          </div>
          <AccountBar sidebar />
        </aside>
        <main className="scan dashboard-content">
          <Dashboard tab={tab} title={title} />
        </main>
      </div>
    </Providers>
  );
}
