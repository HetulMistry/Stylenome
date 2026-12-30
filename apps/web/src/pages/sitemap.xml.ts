import type { APIRoute } from "astro";
import { hosted, sitemapXml } from "../../lib/site";
import { guides } from "../guides";

export const GET: APIRoute = ({ site }) =>
  new Response(
    sitemapXml(
      [
        { path: "/" },
        { path: "/guides/" },
        ...guides,
        { path: "/about/" },
        // Only a site that anyone can join offers these.
        ...(hosted ? [{ path: "/signup/" }, { path: "/login/" }] : []),
        { path: "/privacy/" },
        { path: "/terms/" },
      ],
      site,
    ),
    {
      headers: { "content-type": "application/xml; charset=utf-8" },
    },
  );
