# Search engines

By default every page carries `noindex`, with no canonical URL, social preview metadata or sitemap entry. This asks search engines to exclude the pages. Keep access controls in place for private deployments.

## Publish the public website

Set the public origin at build time, without a path:

```sh
PUBLIC_STYLENOME_SITE_URL=https://stylenome.example bun run build
```

Compose passes the same variable from `.env` to the web image. Rebuild after changing it.

This opens the landing page, the guides, the About page, the privacy policy and the terms to search engines. On a site with [open sign-up](deployment/caddy.md#let-anyone-sign-up), login and sign-up open too. Elsewhere they keep `noindex`. The password, scan, dashboard and 404 pages always keep it. Do not block them in `robots.txt`, because a crawler has to read a page to see that tag.

The landing page, guides, `robots.txt`, `sitemap.xml`, `llms.txt` and `404.html` are complete files in `apps/web/dist/client`. A static host can serve that folder without the API or the worker. Links to the scan page, the dashboard and accounts do not lead to working screens there. Keep the app itself private, as [the deployment guide](deployment/pipeline.md) describes.

Run the route tests with the same public origin used for the build. They check the sitemap against the guide files, then visit every listed page locally with JavaScript disabled. The example domain is only used to verify metadata.

```sh
PUBLIC_STYLENOME_SITE_URL=https://stylenome.example bun run test:e2e tests/e2e/routes.spec.ts
```

To verify the private default, unset the variable in the shell and `.env`, rebuild, then run the same tests without the variable.

On a static host, serve directory URLs with a trailing slash and return `404.html` with HTTP status 404 for missing paths. Check that `/robots.txt`, `/sitemap.xml`, `/llms.txt` and `/social.png` are reachable. After publishing, add the domain to Google Search Console and Bing Webmaster Tools, verify it through DNS and submit `/sitemap.xml`.

## AI assistants

`/llms.txt` tells an AI assistant what Stylenome is and which pages to read. It follows [the llms.txt proposal](https://llmstxt.org/), version 2.1. Every guide also has a Markdown copy without the page around it, such as `/guides/website-to-markdown.md`. Public pages point to `llms.txt` with `rel="describedby"`, and guides to their copy with `rel="alternate"`.

A new guide joins both by itself. The summary and the facts above the lists are in `llmsTxt` in `apps/web/lib/site.ts`. Update them when the product changes. A private build names the project in `llms.txt`, lists nothing and has no Markdown copies.

The file helps an assistant that looks for it. It is not a ranking signal, and [Google Search does not use it](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide). `robots.txt` allows AI crawlers on the same terms as search engines. A group for one crawler would replace the rules under `*`, so repeat the `/api/` rules in any group you add.

## Add or change a guide

Guides are Markdown files in `apps/web/src/pages/guides`. A new file joins the guide list, the footer, the sitemap, `llms.txt` and the Guides tab of the dashboard by itself. Give it the same frontmatter as the others:

- `title` is the heading and the first part of the page title.
- `name` is the short label in the footer and the dashboard.
- `description` is shown under the heading and in search results. Keep it under about 160 characters.
- `updated` is the day the text last changed. Change it only with the text, because the sitemap repeats it.

Describe what the current version does. Check commands and button names against the app.

## Sharing images

`node scripts/social-image.mjs` draws every image below as a compressed PNG. It takes the ribbon from the built landing page, so run `bun run build` first. Rebuild afterwards to publish the new images. Run it after adding a guide or changing a guide title, the logo, the headline or the ribbon.

| File                                   | Size       | Used for                                  |
| -------------------------------------- | ---------- | ----------------------------------------- |
| `apps/web/public/social.png`           | 1200 × 630 | Links to every public page except a guide |
| `apps/web/public/social/<guide>.png`   | 1200 × 630 | Links to one guide, with its title        |
| `apps/web/public/apple-touch-icon.png` | 180 × 180  | The iOS home screen                       |
| `docs/assets/social-preview.png`       | 1280 × 640 | Links to the GitHub repository            |

GitHub does not read its image from the repository. Upload `docs/assets/social-preview.png` by hand under Settings, General, Social preview. Its text and artwork stay inside the 80 pixel margin that GitHub may crop.

Social networks keep a copy of an image they have already seen. After publishing a new one, refresh it with the [Facebook Sharing Debugger](https://developers.facebook.com/tools/debug/) or the [LinkedIn Post Inspector](https://www.linkedin.com/post-inspector/).

`tests/unit/seo.test.ts` and `tests/e2e/routes.spec.ts` cover addresses, sharing images, `llms.txt`, the private default and the 404 page.
