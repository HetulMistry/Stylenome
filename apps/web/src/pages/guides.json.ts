import type { APIRoute } from "astro";
import type { Guide } from "../../lib/site";
import { guides } from "../guides";

// The other guides link to this one for the scan they start from.
const first = "/guides/extract-design-tokens/";

/** The guides for the dashboard, which shows them beside its own sidebar. */
export const GET: APIRoute = async () =>
  Response.json(
    await Promise.all(
      guides
        .toSorted((a, b) => Number(b.path === first) - Number(a.path === first))
        .map(
          async ({
            path,
            compiledContent,
            title,
            name,
            description,
            updated,
          }): Promise<Guide> => ({
            id: path.split("/")[2]!,
            title,
            name,
            description,
            updated,
            html: (await compiledContent())
              // A link to another guide stays in the dashboard.
              .replace(
                /href="\/guides\/([\w-]+)\/"/g,
                'href="/dashboard?tab=guides&amp;guide=$1"',
              )
              // Its page title is "Guides", so every heading moves down a level.
              .replace(
                /(<\/?h)([2-5])\b/g,
                (_, tag: string, level: string) => tag + (Number(level) + 1),
              ),
          }),
        ),
    ),
  );
