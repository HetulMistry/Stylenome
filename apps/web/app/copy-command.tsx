"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { buttonVariants } from "./ui/button";

export function CommandBlock({
  command,
  label = "Terminal",
  action = "Copy commands",
}: {
  command: string;
  label?: string;
  action?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      // Without a secure context there is no clipboard at all.
      setState("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  }

  return (
    <div className="command">
      <div className="command-bar">
        <span>{label}</span>
        <button
          type="button"
          className={buttonVariants({
            variant: "outline",
            size: "sm",
            className: "command-copy",
          })}
          onClick={copy}
        >
          {state === "copied" ? (
            <Check aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          <span aria-live="polite">
            {state === "copied"
              ? "Copied"
              : state === "failed"
                ? "Copy failed"
                : action}
          </span>
        </button>
      </div>
      <pre>
        <code>{command}</code>
      </pre>
    </div>
  );
}
