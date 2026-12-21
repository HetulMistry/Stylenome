# Frontend implementation deferred

Astro handles routing and HTML. The landing page is static HTML with a React island for each interactive part. Every other route hydrates its React screen with a shared TanStack Query provider. Theme effects, dropdowns and the mashup editor load when they are first needed, as described in [performance](../performance.md). Keep Tailwind CSS and the API client boundary. Use the project owner's design resources for new product UI.

## Design and review workflow

Use the owner's design resources to establish typography, spacing, color, and interaction patterns. Pick one primary reference for the flow being designed. Use shadcn/ui as the component base and select at most one animation library if the interactions call for it. Match borrowed components to Stylenome's tokens and verify their licenses before importing them.

1. Read the bundled [Unslop instructions](../../apps/web/.agents/skills/unslop/SKILL.md) before designing or changing a product screen. Set the visual direction and review hierarchy, typography, spacing, copy, and motion against the design resources. Use real scan output, such as token previews and source evidence, when it helps the user understand the product.
2. Read the bundled [Unslop Anything instructions](../../apps/web/.agents/skills/unslop-anything/SKILL.md) for the final review. Exercise the affected flows in the running app at mobile and desktop widths. Check loading, empty and error states, keyboard interaction, focus visibility, and reduced-motion behavior. Use one active review workflow at a time. Record findings in the task or PR and report any checks you could not complete.

Run the optional static detector from the repository root. Use findings to guide the browser review.

```sh
node apps/web/.agents/skills/unslop-anything/scripts/detect.js apps/web/app apps/web/lib
```

The project owner chose react-select for dropdowns. Use the wrapper in `apps/web/app/ui/select.tsx`.

Right-click menus are built on the browser's popover API in `apps/web/app/ui/menu.tsx`. The page actions replace the browser's menu, and on a link they also open or copy that link. Text fields, video, audio and selected text keep the browser's own menu. A library card and a scan history row open actions for their design. Shift with a right click always reaches the browser's menu.

The light and dark themes are color tokens in `apps/web/app/globals.css`. The first visit follows the system setting, and the header toggle saves the visitor's choice in the browser. The project owner asked for the themes of their portfolio: presets and custom palettes derive every token from an accent and a background in `apps/web/app/ui/themes/palette.ts`, and the switch effects in that folder are ported from the portfolio, including their glows. Animations use CSS, scroll timelines and View Transitions, so no animation library is installed. All motion stops when the system asks for reduced motion.

## Pinned review tools

Both tool bundles are stored under `apps/web/.agents/skills`. Codex sessions started in `apps/web` discover them there. Root sessions can read the instructions linked above directly. The project-specific rules in `AGENTS.md` take precedence over the upstream workflows.

| Tool            | Exact upstream revision                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unslop          | [896748a3220f50b16070b065941d9abba9e9b4f3](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3/skills/unslop)                     |
| Unslop Anything | [71b4bbdb658120789fca725e68675f0f137b3aab](https://github.com/erkamyaman/unslop-anything/tree/71b4bbdb658120789fca725e68675f0f137b3aab/skills/unslop-anything) |

Use the bundled versions for Stylenome. Changes to the pins or review policy require the project owner's explicit authorization. The bundles have no role in the deployed app.

## Reference shortlist

| Use                                 | References                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component base and tokens           | [shadcn/ui](https://ui.shadcn.com), [tweakcn](https://tweakcn.com/)                                                                                                                                                                                                                                                 |
| Components and layout ideas         | [21st.dev](https://21st.dev/community/components), [Skiper UI](https://skiper-ui.com/), [Origin UI for Angular](https://www.originui-ng.com/), [Kibo UI](https://www.kibo-ui.com/), [Obsidian UI](https://temp.obsidianui.dev/), [Cult UI](https://cult-ui.com), [affectUI](https://affectui.com)                   |
| Motion and interaction ideas        | [Animate UI](https://animate-ui.com), [Magic UI](https://magicui.design), [Aceternity UI](https://ui.aceternity.com), [React Bits](https://reactbits.dev), [Motion Primitives](https://lnkd.in/dU7JqNW8), [Libraries.dev](https://libraries.dev), Motion, React Spring, Lottie React                                |
| Screen references and design polish | [ThinkUI](https://thinkui.xyz), [Uizze](https://uizze.com), [Taste Skill](https://lnkd.in/dH8-iBKB), [Emil Design Engineering](https://lnkd.in/dwCFfJYN), [Vercel Web Design Guidelines](https://lnkd.in/dV_8NdUE), [Impeccable](https://impeccable.style), [Make Interfaces Feel Better](https://lnkd.in/dstKdHEk) |

The shortlist is for development and review. Keep the deployed UI self-hostable without mandatory external services.
