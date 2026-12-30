---
layout: ../../Guide.astro
title: Track design changes on a website
name: Design changes
description: Rescan a website by hand or on a schedule and compare its colors, type, spacing and screenshots to see exactly which design tokens changed.
updated: "2026-12-30"
---

A redesign is easy to see. A button that went from 16 to 15 pixels is not. Stylenome keeps earlier scans of a website and compares the measured values, so small changes show up too.

## Compare two scans

1. [Scan the website](/guides/extract-design-tokens/) and keep the design.
2. Rescan it later, for example after a release.
3. Open the design, find **Token drift** and pick an earlier scan under **Compare with an earlier scan**.

A table shows each changed token with its value before and after. Screenshots of the same page are compared as well, with the changed areas outlined.

## What counts as drift

A role counts as drifted when it appears, disappears or changes by more than this:

| Value          | Threshold                                    |
| -------------- | -------------------------------------------- |
| Color          | A distance of 2, where black to white is 100 |
| Size           | 1 px                                         |
| Font weight    | 50                                           |
| Line height    | 0.05                                         |
| Letter spacing | 0.2 px                                       |

Choose **Show smaller differences** to see the rest. The comparison does not use AI, so the same two scans always give the same result.

## Repeat a scan

Under **Repeat this scan**, choose every day, week or month. Scans run while Stylenome runs. On a public Stylenome site, the number of repeating scans is limited.

## What to check

- Compare scans of about the same number of pages. Stylenome warns you when they differ.
- Seasonal banners and rotating content can change a screenshot without changing a token.
- Only scan sites you are allowed to analyze.
