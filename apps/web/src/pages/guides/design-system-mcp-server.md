---
layout: ../../Guide.astro
title: Give a coding agent a design system over MCP
name: MCP server for agents
description: Connect Claude Code, Cursor or another MCP client to a scanned design, so the agent reads real tokens and checks its CSS against them.
updated: "2026-12-23"
---

A screenshot tells an agent what a page looks like. It does not give the exact color, the type scale or the padding of a button. Stylenome gives every shared design its own MCP server, so an agent can ask for those values while it writes the interface.

## Share a design

First [scan a website](/guides/extract-design-tokens/) in local mode. Then open the design and choose **Create share link**. The page shows a link for the agent and a ready command for Claude Code.

## Connect the agent

Copy the MCP link into this command, or use the one on the design page:

```sh
claude mcp add --transport http stylenome http://127.0.0.1:4000/api/v1/share/<token>/mcp
```

The **Agents** page has the same setup for Cursor, VS Code and Codex, and shows how often each design was read.

Other clients on the same computer that support Streamable HTTP can use the same link. A hosted assistant cannot open it, because the API listens on `127.0.0.1` only. Attach the downloaded `DESIGN.md` there instead.

## What the agent can ask for

- `get_design_overview` returns the main decisions and lists what else is available.
- `get_tokens` returns the tokens as `css`, a `tailwind` v4 theme or `json`.
- `get_component` returns the measured CSS of one component with its variants and states.
- `get_screenshot` returns a reference image of the source.
- `check_css` lists the colors, fonts, type sizes, radii and spacing in your CSS that are not in the design.

These tools work without an AI provider. `ask_design` and `plan_screen` appear when you configure one.

## A prompt to start with

```text
Call get_design_overview and get_tokens. Build a pricing page with those
tokens, then run check_css on the CSS you wrote and fix what it reports.
```

## Who can read the design

The random token in the link is the only permission, so treat the link like a password. Choosing **Revoke links** on the design page stops the server for that design.
