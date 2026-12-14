"use client";

import { ArrowDownRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "./ui/button";
import type { Token } from "./sample-report";

const stops = [
  "#2964ff",
  "#5942ff",
  "#913aff",
  "#d833cf",
  "#ff386d",
  "#ff6034",
  "#ffad28",
];

function pigment(t: number) {
  const position = t * (stops.length - 1);
  const i = Math.min(Math.floor(position), stops.length - 2);
  const channel = (color: string, start: number) =>
    parseInt(color.slice(start, start + 2), 16);
  return (
    "#" +
    [1, 3, 5]
      .map((start) => {
        const a = channel(stops[i]!, start);
        const b = channel(stops[i + 1]!, start);
        return Math.round(a + (b - a) * (position - i))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
      .toUpperCase()
  );
}

const slices = 72;
const round = (n: number) => Number(n.toFixed(4));

// Keep the projection static. The nested groups rotate each face about
// its own center before the outer matrix projects it onto the page.
const ribbon = (
  <svg viewBox="0 0 640 480" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="white" stopOpacity=".18" />
        <stop offset=".4" stopColor="white" stopOpacity="0" />
        <stop offset="1" stopColor="#15012d" stopOpacity=".3" />
      </linearGradient>
      <rect id="swatch" x="-24" y="-112" width="48" height="224" rx="10" />
      <g id="face">
        <use href="#swatch" />
        <use
          href="#swatch"
          fill="url(#shade)"
          stroke="white"
          strokeOpacity=".8"
          strokeWidth="1.2"
        />
      </g>
      <path id="cross" d="M-6 0H6M0 -6V6" stroke="#a6a6b0" />
      <path id="font-guide" pathLength="1" d="M276 243l-81-143h-30" />
      <path id="color-guide" pathLength="1" d="M187 310l-44 72h-18" />
      <path id="size-guide" pathLength="1" d="M392 219l92 127h46" />
    </defs>
    <use href="#cross" x="48" y="60" />
    <use href="#cross" x="48" y="420" />
    <use href="#cross" x="592" y="420" />
    <g transform="translate(320 240) rotate(-24)">
      {Array.from({ length: slices + 1 }, (_, i) => {
        const t = i / slices;
        const angle = t * Math.PI * 2.1 + 0.2;
        const s = Math.sin(angle),
          c = Math.cos(angle);
        const matrix = [0.54 * c, -s, 0.54 * s, c, (t - 0.5) * 524, 0].map(
          round,
        );
        return (
          <g key={i} transform={`matrix(${matrix.join(" ")})`}>
            <g
              className="twist"
              style={{ animationDelay: `${Math.round(t * 4200) - 4200}ms` }}
            >
              <use
                href="#face"
                className="swatch"
                fill={pigment(t)}
                style={{ animationDelay: `${Math.round(t * 360)}ms` }}
              />
            </g>
          </g>
        );
      })}
    </g>
    <g className="guides" stroke="#72727b" strokeWidth="1.2">
      <use href="#font-guide" />
      <use href="#color-guide" />
      <use href="#size-guide" />
      <g className="signals" strokeWidth="2" strokeLinecap="round">
        <use href="#font-guide" stroke="#913aff" />
        <use href="#color-guide" stroke="#294dc4" />
        <use href="#size-guide" stroke="#e5325b" />
      </g>
      <g fill="white">
        <circle cx="276" cy="243" r="5" />
        <circle cx="187" cy="310" r="5" />
        <circle cx="392" cy="219" r="5" />
      </g>
    </g>
  </svg>
);

export function Spectrum({
  font,
  color,
  size,
  inspect,
}: {
  font: Token;
  color: Token;
  size: Token;
  inspect: (token: Token) => void;
}) {
  const [paused, setPaused] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current!;
    const observer = new IntersectionObserver(([entry]) => {
      element.toggleAttribute("data-offscreen", !entry?.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function steer(event: PointerEvent<HTMLDivElement>) {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const offset = (event.clientX - bounds.left) / bounds.width - 0.5;
    event.currentTarget.style.setProperty("--turn", `${offset * 64}deg`);
  }

  return (
    <div
      className="spectrum"
      ref={container}
      data-paused={paused}
      onPointerMove={steer}
      onPointerLeave={(event) => {
        if (!paused) event.currentTarget.style.removeProperty("--turn");
      }}
    >
      {ribbon}
      <a
        href="#sample"
        className="annotation font-label"
        onClick={() => inspect(font)}
        aria-label="Inspect Arial in the sample report"
      >
        <b>Aa</b> {font.value.split(",")[0]} <ArrowDownRight />
      </a>
      <a
        href="#sample"
        className="annotation hex-label"
        onClick={() => inspect(color)}
        aria-label={`Inspect ${color.value} in the sample report`}
      >
        <i style={{ background: color.value }} /> {color.value.toUpperCase()}{" "}
        <ArrowDownRight />
      </a>
      <a
        href="#sample"
        className="annotation size-label"
        onClick={() => inspect(size)}
        aria-label={`Inspect ${size.value} in the sample report`}
      >
        <svg
          viewBox="0 0 18 18"
          width="18"
          height="18"
          stroke="currentColor"
          fill="none"
          strokeWidth="1.4"
        >
          <path d="M2 3v12M16 3v12M2 9h14m-11-3-3 3 3 3m8-6 3 3-3 3" />
        </svg>
        {size.value} <ArrowDownRight />
      </a>
      <Button
        variant="outline"
        size="sm"
        className="motion-control"
        aria-label={
          paused ? "Play spectrum animation" : "Pause spectrum animation"
        }
        title={paused ? "Play animation" : "Pause animation"}
        onClick={() => {
          if (paused) container.current?.style.removeProperty("--turn");
          setPaused(!paused);
        }}
      >
        {paused ? <Play /> : <Pause />}
      </Button>
    </div>
  );
}
