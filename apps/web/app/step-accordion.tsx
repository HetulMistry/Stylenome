"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export type Step = {
  name: string;
  description: string;
  label: string;
  example: string;
};

export function StepAccordion({
  steps,
  initialOpen = 0,
}: {
  steps: Step[];
  initialOpen?: number;
}) {
  const [open, setOpen] = useState<number | null>(initialOpen);
  const id = useId();
  const list = useRef<HTMLOListElement>(null);

  // Every panel reserves the height of the tallest one, so opening one step
  // while another closes never changes the height of the page.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const contents = [...el.querySelectorAll<HTMLElement>(".step-content")];
    const measure = () => {
      const tallest = Math.max(...contents.map((c) => c.offsetHeight));
      el.style.setProperty("--step-height", `${tallest + 24}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    contents.forEach((c) => observer.observe(c));
    return () => observer.disconnect();
  }, [steps]);

  return (
    <ol className="step-accordion" ref={list}>
      {steps.map(({ name, description, label, example }, index) => {
        const isOpen = open === index;
        const buttonId = `${id}-button-${index}`;
        const panelId = `${id}-panel-${index}`;

        return (
          <li key={name} data-open={isOpen || undefined}>
            <h3>
              <button
                type="button"
                id={buttonId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? null : index)}
              >
                <span className="step-number">0{index + 1}</span>
                <span className="step-name">{name}</span>
                <ChevronDown className="step-chevron" aria-hidden="true" />
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              className="step-panel"
              inert={!isOpen}
            >
              <div className="step-panel-inner">
                <div className="step-body">
                  <div className="step-content">
                    <p>{description}</p>
                    <pre>
                      <span>{label}</span>
                      <code>{example}</code>
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
