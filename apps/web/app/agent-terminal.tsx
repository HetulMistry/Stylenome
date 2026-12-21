"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

// Replies in the format packages/mcp returns, for the bundled Fixture Studio.
const calls = [
  {
    tool: "get_tokens",
    input: '{ format: "tailwind" }',
    reply: `@theme {
  --color-background: #f4f6fb;
  --color-surface: #ffffff;
  --color-text: #18243a;
  --color-accent: #294dc4;
  --font-body: Arial, sans-serif;
  --text-h1: 32px;
  --text-h2: 24px;
  --text-body: 16px;
  --radius-card: 8px;
}`,
  },
  {
    tool: "check_css",
    input: "{ css }",
    reply: `2 values are outside the design:
line 4, background-color: #3355dd. Color is not in the palette.
line 7, font-size: 15px. Value is not in the type scale.`,
  },
  {
    tool: "get_design_brief",
    input: '{ part: "philosophy" }',
    reply: `## Design philosophy

Fixture Studio reads as calm and editorial. A single
cobalt accent marks every action, white cards sit on
a pale blue-grey page, and Arial keeps the type plain
so the content leads.`,
  },
] as const;

export function AgentTerminal() {
  const [active, setActive] = useState(0);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const call = calls[active]!;
  const root = useRef<HTMLDivElement>(null);
  // How much of the reply is shown. The whole reply is in the DOM for screen
  // readers; only the visible copy types out.
  const [typed, setTyped] = useState(Infinity);

  useEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const length = call.reply.length;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      // About 900ms for any reply, so long ones do not drag.
      const shown = Math.ceil(((now - start) / 900) * length);
      setTyped(shown);
      if (shown < length) frame = requestAnimationFrame(tick);
    };
    // Wait until the terminal is on screen, so the first reply is seen typing.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        setTyped(0);
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [call]);

  const done = typed >= call.reply.length;

  function move(event: KeyboardEvent) {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (active + step + calls.length) % calls.length;
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="terminal" ref={root}>
      <div className="terminal-bar">
        <span>stylenome MCP</span>
      </div>
      <div
        role="tablist"
        aria-label="MCP tools"
        className="terminal-tabs"
        onKeyDown={move}
      >
        {calls.map(({ tool }, index) => (
          <button
            key={tool}
            ref={(el) => {
              tabs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === active}
            aria-controls={`${id}-panel`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
          >
            {tool}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${active}`}
        className="terminal-body"
        tabIndex={0}
      >
        <pre key={call.tool}>
          <code>
            <span className="terminal-call">
              <span aria-hidden="true">› </span>
              {call.tool}({call.input})
            </span>
            {"\n"}
            <span className="sr-only">{call.reply}</span>
            <span aria-hidden="true">
              {call.reply.slice(0, typed)}
              {!done && <span className="caret" />}
            </span>
          </code>
        </pre>
      </div>
    </div>
  );
}
