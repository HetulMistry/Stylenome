import type { APIRoute } from "astro";
import { sitemapXml } from "../../lib/site";
import { guides } from "../guides";

export const GET: APIRoute = ({ site }) =>
  new Response(
    sitemapXml([{ path: "/" }, { path: "/guides/" }, ...guides], site),
    {
      headers: { "content-type": "application/xml; charset=utf-8" },
    },
  );
