---
layout: ../../Guide.astro
title: Create a DESIGN.md from a website
name: DESIGN.md
description: Turn a live website into a DESIGN.md, CLAUDE.md or AGENTS.md with measured colors, type, spacing and component rules for your coding agent.
updated: "2026-12-30"
---

A coding agent that only hears "make it clean and modern" invents its own colors and spacing. A `DESIGN.md` in the project gives it real values and rules to follow. Stylenome writes that file from a website you choose, such as your own marketing site.

## Make the file

1. [Scan the website](/guides/extract-design-tokens/) and open the finished design.
2. Find **Use this design**.
3. Download the file your tool reads.

| File        | For                      |
| ----------- | ------------------------ |
| `DESIGN.md` | Any AI tool, or a person |
| `CLAUDE.md` | Claude Code              |
| `AGENTS.md` | Codex and other agents   |

All three describe the same design. If your project already has a `CLAUDE.md` or `AGENTS.md`, keep it and add a line that points to `DESIGN.md`.

## What is inside

The file covers color roles, the type scale, spacing, corners, component states, responsive behavior, motion, accessibility and page patterns. The values are measured in Chromium, so they are the ones the browser used.

Text taken from the scanned site is labeled as sample data. Still, read a file from a site you don't know before you give it to an agent.

## Use it with an agent

Put the file in the root of the project and start with a small screen:

```text
Read DESIGN.md. Build a settings page with its tokens and component
rules. Don't add colors or sizes that are not in the file.
```

## File or MCP server

A file works offline and stays in your repository. An [MCP server](/guides/design-system-mcp-server/) lets the agent look up one component or check its CSS, and it follows later rescans. You can use both.
