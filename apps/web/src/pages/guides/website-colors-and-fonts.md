---
layout: ../../Guide.astro
title: Find the colors and fonts of a website
name: Colors and fonts
description: Get a website's color palette as hex values with their roles, plus its font families, sizes and weights, measured from the page instead of a screenshot.
updated: "2026-12-30"
---

A color picker gives you one pixel at a time and does not say what the color is for. Stylenome reads the computed style of the visible elements on a page, so you get the palette and the type scale together, with the job each value does.

## Scan the site

On a public Stylenome site, [create an account](/signup). To run it on your own computer, follow [the setup in the design tokens guide](/guides/extract-design-tokens/). Then:

1. Open the dashboard and choose **New scan**.
2. Enter the website address and pick how many pages to read.
3. Choose **Scan website** and open the design when it is finished.

## Read the color palette

**Colors** lists each main color as a hex value with its role, such as background, surface, text or accent. One color can have several roles. Colors without a clear role are under **Also used**.

Colors inside photos and videos are not part of the palette, because only styles are measured.

## Read the fonts

**Type scale** names the font families and where they are used, then lists each text role with its size in pixels and its weight. Type your own words into **Sample text** to see them at those sizes.

A font that is not installed on your device is shown in its fallback, so trust the name rather than the shape of the letters.

## Take them with you

Under **Design tokens**, download the same values as CSS variables, DTCG JSON, Figma variables or Penpot tokens. A CSS file starts like this:

```css
:root {
  --color-accent: #ff0080;
  --text-body: 16px;
}
```

## Before you reuse them

- A font needs its own license, even when you know its name.
- Check the contrast of text and background again in your own layout.
- Use a palette as a starting point. Don't copy a brand in a way that could confuse people.
