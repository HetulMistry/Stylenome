# Frontend implementation and interaction design

Astro handles routing and HTML. The landing page is static HTML with a React island for each interactive part. Guides are Markdown pages with the same static shell. These pages are written at build time, with [search engine metadata](../seo.md). Every other route hydrates its React screen with a shared TanStack Query provider. Theme effects, dropdowns and the mashup editor load when they are first needed, as described in [performance](../performance.md). Keep Tailwind CSS and the API client boundary. Use the project owner's design resources for new product UI.

## Interaction design

Stylenome should feel like a design tool you can play with. Give people something to discover in a preview or illustration. Keep the surrounding controls steady so they can still read a report, compare scans or copy a token quickly.

The [landing page](../../apps/web/src/pages/index.astro) and [its styles](../../apps/web/app/landing.css) show the balance. The swatch deck pivots around a pin, folds on press and deals another palette on release. Repeated clicks reveal “Printer out of ink.” The easing graph lets visitors try the motion it describes. The hero ribbon parts around the pointer to name one swatch, and a click sends a turn along it. These interactions reward curiosity without changing a saved design.

On wide windows with a mouse, the landing page's scrollbar is [a strand of the deck's swatches](../../apps/web/src/Strand.astro), one color for each section. The part in view is lit, turns with the scroll and lies flat while dragged. Pointing at the strand names a section by its selector. Touch, narrow, high-contrast and script-free visits keep the browser's scrollbar.

### Choosing the right interaction

| Technique          | When to use it                                                       | Example                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Origin-aware UI    | Show where a surface came from and where it goes when dismissed.     | Open a context menu from the click point. If it flips near a screen edge, animate from the nearest corner. For keyboard input, anchor it to the focused item. |
| Spatial continuity | Keep the same object recognizable as its state changes.              | Expand a swatch into its inspector and return focus to the swatch on close. Preserve the surrounding scroll position.                                         |
| Tactile depth      | Make an object respond according to its shape and function.          | Compress a control slightly on press. Let a lifted swatch cast a tighter shadow as it settles. Keep its hit area still.                                       |
| Exaggerated motion | Give an occasional playful gesture a clear beginning and end.        | Let the deck fold inward, overshoot once and settle. Skip the flourish on repeated utility actions like copying values.                                       |
| Staggered feedback | Show a meaningful sequence or direction.                             | Deal colors from one end of a deck to the other. Keep all controls usable throughout.                                                                         |
| Easter eggs        | Reward exploration with a small, reversible surprise tied to design. | Cycle a preview through a grayscale palette and back to the original. Keep saved tokens, exports and theme preferences untouched.                             |

Use these selectively. A single well-chosen response is enough. Avoid moving every card, playing entrance animations on every visit or adding idle motion to fill empty space. Keep essential actions visible without requiring a hidden gesture.

### Controls

Give each action the weight of its job. The main action of a section is filled (`default`). A real alternative, such as Rescan or Copy, is `outline`. Cancel, close, undo, reset, show more and other minor actions are `ghost`, which has no edge or shadow. Files to download are rows in a `FileList`, not a set of buttons.

Controls are cut from the same stock as the swatches, in `apps/web/app/ui/controls.css`. A `Button`, a link styled as one and a closed dropdown are chips with a lit top and a 2px edge, and a press pushes them into the page. A toggle stays down while it is on, and so does a button whose panel is open or whose action is running. Text fields and unchecked boxes are wells. Actions without an outline, such as the icons in a history row, shrink and dim instead, and links only dim.

The light and shade are white and black at low strength and the edge is mixed from the theme's own colors, so custom palettes need no extra tokens. Presses go down in 50ms, so a quick tap still shows, and come back up in 200ms. An invisible area covers the edge and the travel, because a control that moves away from the pointer loses the click. With reduced motion the shading changes and nothing moves.

### Implementation and verification

- Prefer existing CSS, Web Animations and View Transitions. Animate transforms and opacity where practical. Keep text sharp, avoid layout shifts and let rapid input interrupt or reverse a transition from its current state.
- Give interactive objects visible focus and native keyboard activation. Provide a tap equivalent for hover interactions that reveal information. With reduced motion enabled, show the updated state immediately without travel, tilt or bounce.
- During final review, try rapid activation, reversal, dismissal near viewport edges and keyboard-only use where applicable. Check touch layouts, both themes and reduced motion. Confirm that optional effects never delay an action or alter user data.

## Design and review workflow

Use the owner's design resources to establish typography, spacing, color, and interaction patterns. Pick one primary reference for the flow being designed. Use shadcn/ui as the component base and select at most one animation library if the interactions call for it. Match borrowed components to Stylenome's tokens and verify their licenses before importing them.

1. Read the bundled [Unslop instructions](../../apps/web/.agents/skills/unslop/SKILL.md) before designing or changing a product screen. Set the visual direction and review hierarchy, typography, spacing, copy, and motion against the design resources. Use real scan output, such as token previews and source evidence, when it helps the user understand the product.
2. Read the bundled [Unslop Anything instructions](../../apps/web/.agents/skills/unslop-anything/SKILL.md) for the final review. Exercise the affected flows in the running app at mobile and desktop widths. Check loading, empty and error states, keyboard interaction, focus visibility, and reduced-motion behavior. Use one active review workflow at a time. Record findings in the task or PR and report any checks you could not complete.

During implementation, use the [Stylenome development guides](../../apps/web/.agents/skills/stylenome/SKILL.md) for the relevant development tasks. They supplement the two workflows above without adding a review stage.

Run the optional static detector from the repository root. Use findings to guide the browser review.

```sh
node apps/web/.agents/skills/unslop-anything/scripts/detect.js apps/web/app apps/web/lib
```

The project owner chose react-select for dropdowns. Use the wrapper in `apps/web/app/ui/select.tsx`.

Right-click menus are built on the browser's popover API in `apps/web/app/ui/menu.tsx`. The page actions replace the browser's menu, and on a link they also open or copy that link. Text fields, video, audio and selected text keep the browser's own menu. A library card and a scan history row open actions for their design. Shift with a right click always reaches the browser's menu.

The live preview on reports and in Mashup shows a sample page at the three widths a scan measures, scaled to the room there is. The page carries both themes and switches by message, so it keeps its scroll position. If the design has no measured theme of that kind, `packages/dna/src/preview.ts` works one out by trading its text and background colors, and the note under the preview says so. Edges, headline size, columns and the menu follow the measured screens. A worked-out theme never enters tokens or exports.

The light and dark themes are color tokens in `apps/web/app/globals.css`. The first visit follows the system setting, and the header toggle saves the visitor's choice in the browser. The project owner asked for the themes of their portfolio: presets and custom palettes derive every token from an accent and a background in `apps/web/app/ui/themes/palette.ts`, and the switch effects in that folder are ported from the portfolio, including their glows. Animations use CSS, scroll timelines and View Transitions, so no animation library is installed. All motion stops when the system asks for reduced motion.

Scan history, Library and Palettes share a color ribbon in `apps/web/app/dashboard/ink-ribbon.tsx`. It has a slat for each design using a color, up to six. Near-identical colors merge, and only the 36 most used are shown. Choosing a color filters the list, and hovering or focusing a design lifts its slats. The slats are radio buttons, so arrow keys move between colors. Library screenshots carry the design's palette as a swatch deck that fans open on hover or focus. Home shows recent designs on the same cards. Pointing at one lends its palette to the ribbon above, and pointing at a color chip or its part of the ribbon lifts both.

On touch screens, `pointer: coarse` rules make workspace buttons 44 pixels tall and text fields 16 pixels, because iOS zooms the page into smaller fields. They follow the input device and not the width, so a tablet gets them and a narrow desktop window keeps the compact controls. `tests/e2e/mobile-app.spec.ts` checks the dashboard and a report at 320 and 390 pixels.

A new account starts at `/welcome`, with three steps that each do something real: read a sample page with the scan beam, choose a theme, start a first scan. **Skip to dashboard** is on every step. The server remembers who still needs the introduction, so a skip counts on every device. It ends when it is skipped or a scan starts, and leaving never waits for that to be saved.

One set of pieces plays all three pictures in `apps/web/app/welcome/stage.tsx`. The parts of the sample page gather into a swatch deck of themes, then lay out a blank page for the address being typed. CSS transitions carry every change, so a quick Back turns it around from where it is. Each step has an address, all steps share one grid cell, and the buttons under them keep their place. The first scan reads 12 pages without the full text, because a report opens only once its scan is done.

Home is a dashboard. Its totals, suggestions, activity and charts are derived in `apps/web/app/dashboard/insights.ts` from the library response, and nothing on it is sample data once a design is finished. A panel without data says so or is left out. Agents lists the designs a coding tool can read, gives the setup for each client and shows the calls the API counted. Creating a share link there stays an explicit choice, because the link works for anyone who has it.

Guides is a tab like the others, so the sidebar never sends anyone to the public pages, which have their own header and footer. The open guide sits beside the list of all of them, in the text styles of `apps/web/app/reading.css`. `apps/web/src/pages/guides.json.ts` writes every guide into one file at build time and points the links between them back into the tab. The dashboard fetches that file when the pointer or focus reaches the sidebar links, before the click.

A design report opens inside the dashboard shell but stays a document of its own, so the sidebar links load normally. Its cover holds the picture, palette and actions, and a sticky bar marks the section being read. Spacing, corners, shadows and breakpoints are drawn from the measured values. Component samples use the measured styles of each variant, and choosing a state applies the rule found for it. Those styles come from another website, so `apps/web/app/dashboard/[id]/sample-style.ts` admits only visual properties and refuses any value that could load an address.

[One file](../../apps/web/app/50x.html) is the page for every server error. Caddy shows it while Nginx is away, Nginx while the web app is, and the web app itself when a page breaks. It loads nothing else, copies the color tokens and theme script, and tries again by itself. Its wheel is the 404 page's, out of ink, and refills one swatch at a time until the next try. A test compares the copies. Inside the app, `apps/web/app/ui/failure.tsx` takes the place of a screen that did not load, is not there or broke.

## Pinned review tools

The tool bundles are stored under `apps/web/.agents/skills`. Codex sessions started in `apps/web` discover them there. Root sessions can read the instructions linked above directly. The project-specific rules in `AGENTS.md` take precedence over the upstream workflows.

| Tool            | Exact upstream revision                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unslop          | [896748a3220f50b16070b065941d9abba9e9b4f3](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3/skills/unslop)                     |
| Unslop Anything | [71b4bbdb658120789fca725e68675f0f137b3aab](https://github.com/erkamyaman/unslop-anything/tree/71b4bbdb658120789fca725e68675f0f137b3aab/skills/unslop-anything) |

Use the bundled versions for Stylenome. Changes to the pins or review policy require the project owner's explicit authorization. The bundles have no role in the deployed app.

## Stylenome design references

Use the [workspace controls](../../apps/web/app/ui/) for component behavior, the [theme tokens](../../apps/web/app/globals.css) for color and the [landing page](../../apps/web/src/pages/index.astro) for interactive examples. Check report layouts against the [scan fixture](../../tests/integration/site-scan.test.ts) and its measured values. Keep the deployed UI self-hostable without mandatory external services.
