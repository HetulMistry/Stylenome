import {
  BookOpen,
  House,
  Palette,
  Bookmark,
  History,
  Layers,
  Library,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useRef, useState, type MouseEvent } from "react";
import { Providers } from "../providers";
import { ThemeToggle } from "../ui/theme-toggle";
import { Button } from "../ui/button";
import { lazyPart } from "../ui/lazy";
import { BrandMark, Wordmark } from "../wordmark";
import { Dashboard, type Tab } from "./dashboard";
import { guidesQuery } from "./guides";
import { useSession } from "../account";
import { Notices } from "./notices";
import { AccountBar } from "./session";

const DesignDetail = lazyPart(
  async () => (await import("./[id]/detail")).DesignDetail,
);

const tabs = [
  ["home", "Home", House],
  ["history", "Scan history", History],
  ["library", "Library", Library],
  ["bookmarks", "Bookmarks", Bookmark],
  ["palettes", "Palettes", Palette],
  ["mashup", "Mashup", Layers],
  ["agents", "Agents", Plug],
  ["guides", "Guides", BookOpen],
] as const satisfies readonly [Tab, string, typeof History][];

export default function DashboardPage({
  tab: requested,
  design,
}: {
  tab?: string | undefined;
  /** Shows the report of this design in place of a tab. */
  design?: string;
}) {
  return (
    <Providers>
      <Workspace requested={requested} design={design} />
    </Providers>
  );
}

function Workspace({
  requested,
  design,
}: {
  requested: string | undefined;
  design: string | undefined;
}) {
  const fixture = useSession().data?.fixtureOnly;
  const client = useQueryClient();
  const [route, setRoute] = useState({ requested, search: "" });
  const [tab, title] = tabs.find(([key]) => key === route.requested) ?? tabs[1];
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(240);
  const drag = useRef<{ x: number; width: number; collapsed: boolean } | null>(
    null,
  );
  useEffect(() => {
    const root = document.documentElement;
    setCollapsed(root.hasAttribute("data-sidebar-collapsed"));
    setWidth(parseInt(root.style.getPropertyValue("--expanded-width")) || 240);
  }, []);

  /** Ahead of the click, so that Guides opens like the other tabs. */
  function loadGuides() {
    client.query(guidesQuery).catch(() => {
      // The tab asks again when it opens, and shows the error.
    });
  }

  function showLocation() {
    const params = new URLSearchParams(location.search).getAll("tab");
    setRoute({
      requested:
        location.pathname === "/app"
          ? "home"
          : params.length === 1
            ? params[0]
            : undefined,
      search: location.search,
    });
    setOpen(false);
    main.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (design) return;
    window.addEventListener("popstate", showLocation);
    return () => window.removeEventListener("popstate", showLocation);
  }, [design]);

  function navigate(event: MouseEvent<HTMLDivElement>) {
    // A report has a document of its own, so its links load normally.
    if (
      design ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = (event.target as Element).closest("a");
    if (
      !link ||
      link.target ||
      link.hasAttribute("download") ||
      link.origin !== location.origin ||
      link.hash ||
      !["/app", "/dashboard"].includes(link.pathname)
    )
      return;
    event.preventDefault();
    if (location.href !== link.href) history.pushState(null, "", link.href);
    showLocation();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function resize(next: number, fold = false, save = true) {
    const size = Math.max(232, Math.min(360, next));
    const root = document.documentElement;
    root.style.setProperty("--expanded-width", size + "px");
    root.toggleAttribute("data-sidebar-collapsed", fold);
    setWidth(size);
    setCollapsed(fold);
    if (save)
      try {
        localStorage.setItem("stylenome.sidebar.width", String(size));
        localStorage.setItem(
          "stylenome.sidebar",
          fold ? "collapsed" : "expanded",
        );
      } catch {
        // Layout still works when storage is blocked.
      }
  }
  function toggleSidebar() {
    resize(width, !collapsed);
  }
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <div className="dashboard-shell" onClick={navigate}>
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
          <Wordmark href="/app" />
          <Button
            size="sm"
            variant="outline"
            className="rail-toggle"
            aria-label={toggleLabel}
            title={`${toggleLabel} (saved in this browser)`}
            aria-expanded={!collapsed}
            aria-controls="workspace-nav"
            onClick={(event) => {
              if (event.detail > 0) event.currentTarget.blur();
              toggleSidebar();
            }}
          >
            <span className="rail-mark">
              <BrandMark />
            </span>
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
        <nav
          id="workspace-nav"
          aria-label="Dashboard"
          onPointerEnter={loadGuides}
          onFocus={loadGuides}
        >
          {tabs
            .filter(([key]) => !fixture || key === "home" || key === "guides")
            .map(([key, label, Icon]) => (
              <a
                key={key}
                href={key === "home" ? "/app" : `/dashboard?tab=${key}`}
                aria-label={label}
                title={label}
                aria-current={
                  !design &&
                  (fixture && tab !== "guides" ? "home" : tab) === key
                    ? "page"
                    : undefined
                }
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
      <div
        className="rail-grip"
        role="separator"
        tabIndex={0}
        aria-label="Sidebar width"
        aria-orientation="vertical"
        aria-valuemin={72}
        aria-valuemax={360}
        aria-valuenow={collapsed ? 72 : width}
        aria-valuetext={collapsed ? "Collapsed" : width + " pixels"}
        title="Drag to resize · Double-click or Enter to toggle · Shift + double-click or Home to reset"
        onDoubleClick={(event) =>
          event.shiftKey ? resize(240) : toggleSidebar()
        }
        onKeyDown={(event) => {
          switch (event.key) {
            case "Enter":
              toggleSidebar();
              break;
            case "Home":
              resize(240);
              break;
            case "End":
              resize(360);
              break;
            case "ArrowLeft":
              if (!collapsed)
                resize(width <= 232 ? width : width - 8, width <= 232);
              break;
            case "ArrowRight":
              resize(collapsed ? width : width + 8);
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, width, collapsed };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || !event.currentTarget.hasPointerCapture(event.pointerId))
            return;
          const delta = event.clientX - start.x;
          if (
            Math.abs(delta) < 3 &&
            !event.currentTarget.hasAttribute("data-dragging")
          )
            return;
          event.currentTarget.setAttribute("data-dragging", "");
          const next = (start.collapsed ? 72 : start.width) + delta;
          resize(next < 152 ? start.width : next, next < 152, false);
        }}
        onLostPointerCapture={(event) => {
          const start = drag.current;
          drag.current = null;
          if (start) event.currentTarget.blur();
          if (start && event.currentTarget.hasAttribute("data-dragging")) {
            event.currentTarget.removeAttribute("data-dragging");
            resize(width, collapsed);
          }
        }}
        onPointerCancel={() => {
          if (drag.current)
            resize(drag.current.width, drag.current.collapsed, false);
        }}
      />
      <main
        className="scan dashboard-content"
        ref={main}
        tabIndex={-1}
        aria-label={design ? "Design report" : title}
      >
        <Notices />
        {design ? (
          <Suspense fallback={<p role="status">Loading the design</p>}>
            <DesignDetail id={design} />
          </Suspense>
        ) : (
          <Dashboard
            key={tab === "mashup" ? route.search : tab}
            tab={tab}
            title={title}
          />
        )}
      </main>
    </div>
  );
}
