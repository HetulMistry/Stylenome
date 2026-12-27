"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight } from "lucide-react";
import { CommandBlock } from "./copy-command";

export type Workflow = {
  name: string;
  summary: string;
  description: string;
  command: string;
  guide: string;
};

export function Workflows({ workflows }: { workflows: Workflow[] }) {
  const [active, setActive] = useState(0);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(event: KeyboardEvent) {
    const step =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = (active + step + workflows.length) % workflows.length;
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="workflows">
      <div
        role="tablist"
        aria-label="Ways to run Stylenome"
        aria-orientation="vertical"
        className="workflow-tabs"
        onKeyDown={move}
      >
        {workflows.map(({ name, summary }, index) => (
          <button
            key={name}
            ref={(el) => {
              tabs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === active}
            aria-controls={`${id}-panel-${index}`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
          >
            <span className="workflow-name">{name}</span>
            <span className="workflow-summary">{summary}</span>
          </button>
        ))}
      </div>
      {workflows.map(({ name, description, guide, command }, index) => (
        <div
          key={name}
          role="tabpanel"
          id={`${id}-panel-${index}`}
          aria-labelledby={`${id}-tab-${index}`}
          inert={index !== active}
          className="workflow-panel"
        >
          <div className="workflow-details">
            <p>{description}</p>
            <a className="text-link" href={guide}>
              Setup guide <ArrowUpRight />
            </a>
          </div>
          <CommandBlock command={command} />
        </div>
      ))}
    </div>
  );
}
