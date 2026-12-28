---
layout: ../../Guide.astro
title: Extract design tokens from a website
name: Design tokens
description: Scan a public website and download its colors, type scale, spacing, radii and motion as DTCG JSON, CSS variables or a Tailwind v4 theme.
updated: "2026-12-23"
---

Stylenome opens a site in Chromium, reads the computed style of its visible elements and groups the values into named tokens. The values are measured from the page, not guessed from a screenshot, and each one keeps the page and selector it came from.

## Start Stylenome

On a public Stylenome site, [create an account](/signup) and go on to the next step. To run it on your own computer, you need Node.js 24 LTS and Bun 1.4.5. In a [clone of the repository](https://github.com/HetulMistry/Stylenome), run:

```sh
bun install
bun run playwright install chromium
bun run dev:local
```

Local mode needs no database. Open `http://127.0.0.1:3000/signup` and create an account. It is stored on your disk.

## Scan the website

1. Open the dashboard and choose **New scan**.
2. Enter the website address.
3. Pick how many pages to read, then choose **Scan website**.

The scan reads robots.txt and the sitemap, then follows the site's own links. It checks the first four pages at 1440, 768 and 390 px, so the file also covers responsive changes.

## Download the tokens

Open the finished design and find **Design tokens**. The two files use matching names:

- `tokens.json` follows the Design Tokens Community Group format.
- `tokens.css` holds the same tokens as CSS custom properties.

A color, a type size and a gap look like this in the CSS file:

```css
:root {
  --color-accent: #ff0080;
  --text-body: 16px;
  --space-gap: 12px;
}
```

In the JSON file, the same type size is `text.body`:

```json
{
  "text": {
    "body": {
      "$type": "dimension",
      "$value": { "value": 16, "unit": "px" }
    }
  }
}
```

**Download brand kit** puts both files in one ZIP with a source manifest and rendered crops of logos and images. For a Tailwind v4 `@theme` block, ask the design's [MCP server](/guides/design-system-mcp-server/) for tokens in the `tailwind` format.

## What to check

- Screens behind a login are not read.
- Stylesheets from another origin and complex selectors can be missing from component states.
- Check usage rights before you reuse logos, images or fonts. Give your own product its own name and copy.
