# Third-party notices

This project uses third-party dependencies that retain their own licenses. Direct runtime projects use MIT (Astro, jose, React, Tailwind CSS, TanStack Query, Fastify and its plugins, Zod, Cheerio, ipaddr.js, Pino, Drizzle ORM, node-postgres, pg-boss, react-select, the Resend SDK) or Apache-2.0 (Playwright, the Model Context Protocol SDK, the OpenRouter SDK). Chromium and operating-system packages carry their own notices. PostgreSQL uses the PostgreSQL License. Browser binaries are obtained through Playwright during installation and are not tracked in the repository.

Audit the resolved dependency graph after generating the lockfile. Use package license metadata and bundled license files to verify redistribution obligations before packaging. Retain provenance and original license information for any future third-party site assets, fonts, or model weights.

## Landing page

The web app uses the shadcn/ui button pattern (MIT), Class Variance Authority (Apache-2.0), Lucide React (ISC, with Feather-derived icons under MIT), and a locally served copy of Geist via Fontsource (SIL Open Font License 1.1). See the [Geist license](apps/web/public/geist-license.txt). The GitHub mark links to the project repository.

## Design analysis and development

Stylenome’s design analysis draws on Senlin’s work on design trade-offs. The development guides adapt Paul Bakaus’s design guidance (version 4.13.20, revision `3c761b60f7ef4c27c8254692b7138b63ff9a90df`) for Stylenome’s scan, report and export workflows. See the [Apache 2.0 license](apps/web/.agents/skills/stylenome/LICENSE) and [upstream notices](apps/web/.agents/skills/stylenome/NOTICE.md).

## Motion model and theme effects

`packages/motion` rewrites the animation model of [Reanimate](https://github.com/reanimate/reanimate) (Unlicense) in TypeScript. No Reanimate code is included. The theme presets and switch effects in `apps/web/app/ui/themes` come from the project owner's portfolio, [hetulmistry.tech](https://hetulmistry.tech), and are included with their authorization.

## Frontend review tools

- Unslop by Damir Sokolovsky is bundled for development under [CC BY 4.0](apps/web/.agents/skills/unslop/LICENSE). [Pinned upstream source](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3/skills/unslop).
- Unslop Anything by Erkam Yaman is bundled for development under the [MIT License](apps/web/.agents/skills/unslop-anything/LICENSE). [Pinned upstream source](https://github.com/erkamyaman/unslop-anything/tree/71b4bbdb658120789fca725e68675f0f137b3aab/skills/unslop-anything).
