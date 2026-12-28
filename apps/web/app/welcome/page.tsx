import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Palette } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, siteAddress } from "../../lib/api";
import { explain } from "../account";
import { useRequiredSession } from "../dashboard/session";
import { Providers } from "../providers";
import { Button, buttonVariants } from "../ui/button";
import { builtins, presets } from "../ui/themes/palette";
import { panelId, Swatch } from "../ui/themes/panel";
import { isActive, loadEffects, useThemeState } from "../ui/themes/store";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { Stage } from "./stage";

/** Each step has an address, so Back, Forward and a reload keep their place. */
const steps = ["page", "theme", "scan"] as const;
const sample = "https://stylenome.test/";

const themes = [
  "light",
  "paper",
  "mint",
  "sakura",
  "nord",
  "dracula",
  "dark",
].map((id) => [...builtins, ...presets].find((theme) => theme.id === id)!);

const findings = [
  ["Colors and type", "with the CSS they came from"],
  ["Components", "with hover and focus states"],
  ["Motion", "rebuilt as CSS and JavaScript"],
  ["DESIGN.md", "a file for your coding tools"],
];

/**
 * Leaving never waits for this. If it is not saved, the next login offers the
 * introduction again.
 */
const finish = () => void api.finishOnboarding().catch(() => {});

export default function WelcomePage() {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
          <a
            href="/app"
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "account",
            })}
            onClick={finish}
          >
            Skip to dashboard
          </a>
        </div>
      </header>
      <main className="wrap scan">
        <Introduction />
      </main>
    </Providers>
  );
}

function Introduction() {
  const client = useQueryClient();
  const session = useRequiredSession();
  const fixture = session.data?.fixtureOnly;
  const theme = useThemeState();
  const [step, setStep] = useState(0);
  const [url, setUrl] = useState("");
  const panels = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    const show = () =>
      setStep(Math.max(0, steps.indexOf(location.hash.slice(1) as "page")));
    // The links work before this script does, so it may start on any step.
    show();
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, []);
  useEffect(() => {
    // The page opens without taking the focus. Every move from there does.
    moved.current ||= step > 0;
    if (moved.current)
      panels.current?.children[step]?.querySelector("h1")?.focus();
  }, [step]);

  useEffect(() => {
    // While a theme sweeps in, the browser sends every click to the root.
    const pass = ({ target, x, y }: MouseEvent) => {
      if (target !== document.documentElement) return;
      for (const button of actions.current!.querySelectorAll<HTMLElement>(
        "a:not([inert]), button",
      )) {
        const box = button.getBoundingClientRect();
        if (x > box.left && x < box.right && y > box.top && y < box.bottom)
          button.click();
      }
    };
    document.addEventListener("click", pass);
    return () => document.removeEventListener("click", pass);
  }, []);

  const start = useMutation({
    mutationFn: async () =>
      fixture
        ? "/scan?id=" + (await api.startScan(sample)).id
        : // A short scan, so that the first report is ready within minutes.
          "/dashboard/" +
          (await api.scanSite(siteAddress(url), 12, false, true)).id,
    onSuccess: (report) => {
      finish();
      window.location.assign(report);
      // Still pending while it leaves, until Back shows this page again.
      return new Promise((shown) =>
        window.addEventListener("pageshow", shown, { once: true }),
      );
    },
  });
  const busy = start.isPending;
  const address = fixture ? sample : url;
  const error = start.error ?? session.error;
  const panel = (index: number) => ({
    className: "welcome-step",
    inert: index !== step,
    "data-side": index < step ? "past" : index > step ? "next" : undefined,
  });
  const heading = { tabIndex: -1, "aria-describedby": "welcome-progress" };
  return (
    <div className="auth-layout welcome">
      <div className="auth">
        <div className="welcome-steps" ref={panels}>
          <section {...panel(0)}>
            <h1 {...heading}>Take a page apart</h1>
            <p className="auth-intro">
              Stylenome opens a website in its own browser and measures what is
              on it. Drag the beam to see a page next to what was read from it.
            </p>
            <dl className="welcome-list">
              {findings.map(([name, detail]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{detail}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section {...panel(1)}>
            <h1 {...heading}>Choose a theme</h1>
            <p className="auth-intro">
              Scanned colors keep their own values in every theme. You can
              change yours at any time with the palette button.
            </p>
            <ul className="theme-grid welcome-themes">
              {themes.map((item) => (
                <Swatch
                  key={item.id}
                  theme={item}
                  active={isActive(theme, item)}
                />
              ))}
              <li>
                <button
                  type="button"
                  className="theme-chip"
                  popoverTarget={panelId}
                  onClick={loadEffects}
                >
                  <Palette aria-hidden />
                  <span>All themes</span>
                </button>
              </li>
            </ul>
          </section>
          <section {...panel(2)}>
            <h1 {...heading}>
              {fixture ? "Scan the sample page" : "Scan your first website"}
            </h1>
            <p className="auth-intro">
              {fixture
                ? "This server only scans the sample page that comes with it. Run it to see what a report holds."
                : "Try your own site or one you admire. This scan reads up to 12 public pages and takes a few minutes."}
            </p>
            <form
              id="first-scan"
              className="scan-form"
              onSubmit={(event) => {
                event.preventDefault();
                // Asked directly, because busy lags behind a double click.
                if (!client.isMutating()) start.mutate();
              }}
              noValidate
            >
              <label htmlFor="first-site">Website address</label>
              <div>
                <input
                  id="first-site"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  placeholder="example.com"
                  readOnly={fixture}
                  value={address}
                  onChange={(event) => setUrl(event.target.value)}
                  aria-describedby="first-status"
                  aria-invalid={start.isError}
                />
              </div>
              <p id="first-status" role="status" data-failed={Boolean(error)}>
                {error
                  ? explain(error)
                  : busy
                    ? "Starting the scan…"
                    : "You can close the tab while it runs. The report waits in Scan history."}
              </p>
            </form>
          </section>
        </div>
        <div className="actions" ref={actions}>
          {step < 2 ? (
            <a href={"#" + steps[step + 1]} className={buttonVariants()}>
              Continue
            </a>
          ) : (
            <Button
              type="submit"
              form="first-scan"
              aria-disabled={busy}
              aria-busy={busy}
            >
              Start scan
            </Button>
          )}
          <a
            href={"#" + steps[Math.max(0, step - 1)]}
            className={buttonVariants({ variant: "outline" })}
            inert={step === 0}
          >
            Back
          </a>
          <p id="welcome-progress" className="welcome-progress">
            <span aria-hidden>
              {steps.map((name, i) => (
                <i key={name} data-on={i <= step} />
              ))}
            </span>
            Step {step + 1} of {steps.length}
          </p>
        </div>
      </div>
      <Stage
        step={step}
        themes={themes}
        address={address.trim().replace(/^https?:\/\/|\/$/gi, "")}
        busy={busy}
      />
    </div>
  );
}
