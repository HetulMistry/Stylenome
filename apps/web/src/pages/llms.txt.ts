import type { APIRoute } from "astro";
import { llmsTxt } from "../../lib/site";
import { guides } from "../guides";

export const GET: APIRoute = ({ site }) =>
  new Response(llmsTxt(guides, site), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
