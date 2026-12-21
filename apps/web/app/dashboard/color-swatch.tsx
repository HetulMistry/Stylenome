import { Check, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";

export function ColorSwatch({
  hex,
  role,
  original,
}: {
  hex: string;
  role: string;
  original?: string | undefined;
}) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 1600);
    return () => clearTimeout(timer);
  }, [message]);
  const Icon = !message ? Copy : message === "Copied" ? Check : X;
  const label = `Copy ${role} ${hex}`;
  return (
    <button
      className="color-swatch"
      type="button"
      title={message || label}
      aria-label={label}
      style={{
        backgroundColor: hex,
        backgroundImage:
          original && original !== hex
            ? `linear-gradient(90deg, ${original} 30%, transparent 30%)`
            : undefined,
      }}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(hex);
          setMessage("Copied");
        } catch {
          setMessage("Copy failed");
        }
      }}
    >
      <Icon aria-hidden />
      <span className="sr-only" role="status">
        {message}
      </span>
    </button>
  );
}
