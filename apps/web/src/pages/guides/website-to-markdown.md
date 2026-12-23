---
layout: ../../Guide.astro
title: Save a whole website as Markdown
name: Website to Markdown
description: Crawl a public website from the command line and save the text of every page as Markdown, including closed panels, tabs and load-more lists.
updated: "2026-12-23"
---

The Stylenome CLI reads a site page by page in Chromium, so text that scripts add after loading is included. The result is one Markdown file for the site and one for each page.

## Run the crawl

You need Node.js 24 LTS and Bun 1.4.5. In a [clone of the repository](https://github.com/HetulMistry/Stylenome), run:

```sh
bun install
bun run playwright install chromium
bun run build:cli
node apps/cli/dist/index.js scrape https://example.com --out ./scrape
```

The crawl follows the sitemap and same-site links, up to 500 pages. Use `--max-pages` to change that, up to 5,000.

## What you get

Each run makes a new folder named after the site:

- `CONTENT.md` holds the text of all pages.
- `pages/0001.md` and so on hold one page each.
- `pages/0001.html` is the rendered HTML, and `pages/0001.source.html` is what the server sent.
- `report.json` lists the pages read, the ones that failed and the ones blocked by robots.txt.

Text in closed panels, tabs, frames and load-more lists is opened and read. Image descriptions, labels and page metadata are kept too.

## What is left out

- Screens behind a login.
- Text drawn inside images or canvas.
- Content that needs a form or a request other than GET.

To save the text along with the design, keep **Save the full text of each page** checked when you [scan a website in the dashboard](/guides/extract-design-tokens/).

Only crawl sites you are allowed to copy.
