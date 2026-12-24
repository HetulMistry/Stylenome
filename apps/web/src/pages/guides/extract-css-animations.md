---
layout: ../../Guide.astro
title: Extract CSS animations from a website
name: CSS animations
description: Record a page's keyframes, transitions and scripted motion on load, scroll, hover, focus and click, then rebuild them as plain CSS and JavaScript.
updated: "2026-12-23"
---

Browser tools show one animation at a time, while it runs. Stylenome loads the page, scrolls it, hovers and tabs through its controls and presses its buttons. It records what moves and which action caused it, then writes the motion out as files you can open.

## Record a page

You need Node.js 24 LTS and Bun 1.4.5. In a [clone of the repository](https://github.com/HetulMistry/Stylenome), run:

```sh
bun install
bun run playwright install chromium
bun run build:cli
node apps/cli/dist/index.js motion https://example.com --out ./motion
```

It reads one page. Add `--pages 3` to read more of the site.

## What you get

- `replay.html` plays every recorded animation on a stand-in element, with speed controls.
- `motion.css` holds the keyframes and transitions as classes.
- `motion.js` adds scroll reveals and click states without dependencies.
- `motion.json` is the structured record.
- `MOTION.md` explains each effect in text you can read or give to a coding agent.

Start with `replay.html`. Find the effect you want, choose **View CSS** and copy its rule.

## What is left out

- Drawings on a 2D canvas, WebGL1 and WebGPU scenes, and Lottie artwork. A WebGL2 scene on the first page is recorded in `scene.html` and described in `SCENE.md`.
- Mobile gestures.
- Motion behind links, forms or a login.

A recording keeps up to 40 distinct effects for each kind of trigger and 120 in total. Scroll-linked motion is normalized to one second, because its real length depends on how fast someone scrolls.

To keep motion with the rest of a design, [scan the site in the dashboard](/guides/extract-design-tokens/) with **Rebuild animations and interactions on the first page** checked.
