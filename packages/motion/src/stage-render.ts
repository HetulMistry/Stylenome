import type { SceneStage } from "./model.js";
import { interactionNames, interactionVerdicts } from "./stage-notes.js";
import { playStage } from "./stage-player.js";
import type { StageRecording } from "./stage.js";

/** Runs in scene.html, next to a serialized copy of playStage. */
export async function mountStage(play: typeof playStage) {
  const get = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const status = get("status");
  const packed = Uint8Array.from(
    atob((get("recording") as HTMLTemplateElement).content.textContent ?? ""),
    (char) => char.charCodeAt(0),
  );
  const recording = (await new Response(
    new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json()) as StageRecording;
  const canvas = get<HTMLCanvasElement>("scene");
  canvas.style.aspectRatio = `${recording.width} / ${recording.height}`;
  canvas.style.background = recording.background;
  let stage: Awaited<ReturnType<typeof playStage>>;
  try {
    stage = await play(canvas, recording);
  } catch (error) {
    status.textContent = `The scene cannot be shown here. ${error instanceof Error ? error.message : ""}`;
    canvas.hidden = get("controls").hidden = true;
    const preview = document.getElementById("preview");
    if (preview) {
      preview.hidden = false;
      status.textContent += " This is the captured picture.";
    }
    return;
  }
  const scroll = get<HTMLInputElement>("scroll");
  const toggle = get<HTMLButtonElement>("play");
  get("scroll-row").hidden = !stage.scrolls;
  toggle.hidden = !stage.loops;
  const help = [
    stage.scrolls ? "scroll over the scene or use the slider" : "",
    stage.points ? "move the pointer" : "",
    stage.drags ? "drag sideways" : "",
  ].filter(Boolean);
  status.textContent = help.length
    ? `To try it: ${help.join(", ")}.`
    : "This scene did not react to scrolling or the pointer.";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let playing = stage.loops && !reduced.matches;
  let seconds = 0;
  let progress = 0;
  let drag = 0;
  let start: number | null = null;
  const pointer = [0, 0];
  const aim = [0, 0];
  const label = () => (toggle.textContent = playing ? "Pause" : "Play");
  label();
  toggle.onclick = () => {
    playing = !playing;
    label();
  };
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!stage.scrolls) return;
      const next = Math.min(
        1,
        Math.max(0, Number(scroll.value) + event.deltaY / 6000),
      );
      // At either end the page around the replay scrolls on.
      if (next === Number(scroll.value)) return;
      event.preventDefault();
      scroll.value = String(next);
    },
    { passive: false },
  );
  canvas.onpointermove = (event) => {
    const box = canvas.getBoundingClientRect();
    aim[0] = ((event.clientX - box.left) / box.width) * 2 - 1;
    aim[1] = ((event.clientY - box.top) / box.height) * 2 - 1;
    if (start !== null)
      drag = Math.min(
        1,
        Math.max(0, (event.clientX - start) / (box.width * 0.25)),
      );
  };
  canvas.onpointerleave = () => aim.fill(0);
  canvas.onpointerdown = (event) => {
    if (!stage.drags) return;
    start = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    start = null;
    drag = 0;
  };
  let last = performance.now();
  const frame = (now: number) => {
    // A frame's timestamp can be earlier than the moment it was requested.
    if (playing) seconds += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const ease = reduced.matches ? 1 : 0.12;
    progress += (Number(scroll.value) - progress) * ease;
    for (const axis of [0, 1])
      pointer[axis]! += (aim[axis]! - pointer[axis]!) * ease;
    stage.draw(seconds, progress, pointer[0], pointer[1], drag);
    canvas.dataset.drawn = "true";
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** A replay when there is one, the captured picture otherwise. Both explain themselves. */
export function renderStage(
  {
    replay,
    preview,
    interactions = [],
  }: Pick<SceneStage, "replay" | "preview" | "interactions">,
  heading: string,
  limits = "",
) {
  const picture = preview
    ? `<img id="preview" src="${preview}" alt="The page as it was captured"${replay ? " hidden" : ""}>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="content-security-policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>3D scene replay</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: light-dark(#fdfdfd, #121215); color: light-dark(#161618, #ececf0); }
main { width: min(1120px, 94%); margin: 16px auto; }
canvas { display: block; width: 100%; max-height: 78vh; object-fit: contain; border-radius: 8px; touch-action: pan-y; }
.controls { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; margin: 12px 0; }
.controls label { display: flex; flex: 1; gap: 12px; align-items: center; }
.controls input { flex: 1; }
#preview { display: block; width: 100%; border-radius: 8px; }
h2 { font-size: 17px; margin: 28px 0 8px; }
.tried { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 20px; margin: 0; padding: 0; list-style: none; }
.tried div { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.tried figure { margin: 0; }
.tried img { display: block; width: 100%; border-radius: 6px; }
.tried p { margin: 0 0 6px; }
[hidden] { display: none !important; }
button { font: inherit; padding: 4px 16px; cursor: pointer; }
</style>
</head>
<body>
<main>
${
  replay
    ? `<canvas id="scene" aria-label="Replay of the 3D scene"></canvas>
<div class="controls" id="controls">
<button type="button" id="play">Play</button>
<label id="scroll-row">Scroll <input type="range" id="scroll" min="0" max="1" step="0.001" value="0"></label>
</div>
${picture}<p id="status" role="status">Preparing the scene</p>`
    : picture
}
${limits ? `<p>${limits}</p>` : ""}
<p>${heading}</p>
${
  interactions.length
    ? `<h2>Before and after each input</h2>
<ul class="tried">
${interactions
  .map(
    ({
      input,
      status,
      before,
      after,
    }) => `<li><p><b>${interactionNames[input]}.</b> ${interactionVerdicts[status]}.</p><div>
<figure><img src="${before}" alt="The scene before"><figcaption>Before</figcaption></figure>
<figure><img src="${after}" alt="The scene after"><figcaption>After</figcaption></figure>
</div></li>`,
  )
  .join("\n")}
</ul>`
    : ""
}
</main>
${
  replay
    ? `<template id="recording">${replay.replace(/[^A-Za-z0-9+/=]/g, "")}</template>
<script>(${mountStage.toString()})(${playStage.toString()});</script>`
    : ""
}
</body>
</html>
`;
}
