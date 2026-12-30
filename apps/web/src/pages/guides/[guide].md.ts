import type { APIRoute } from "astro";
import { guideMarkdown } from "../../../lib/site";
import { guides } from "../../guides";

// A private installation has no address to write into the links.
export const getStaticPaths = () =>
  import.meta.env.SITE
    ? guides.map((guide) => ({
        params: { guide: guide.path.split("/")[2] },
        props: { guide },
      }))
    : [];

export const GET: APIRoute<{ guide: (typeof guides)[number] }> = async ({
  props: { guide },
  site,
}) =>
  new Response(guideMarkdown(guide, await guide.rawContent(), site!), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
