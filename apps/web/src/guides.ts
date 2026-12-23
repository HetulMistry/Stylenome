import type { MarkdownInstance } from "astro";
import type { GuideInfo } from "../lib/site";

/** Every guide, in the order of its file name on disk. */
export const guides = Object.values(
  import.meta.glob<MarkdownInstance<GuideInfo>>("./pages/guides/*.md", {
    eager: true,
  }),
).map(({ url, frontmatter }) => ({ path: `${url}/`, ...frontmatter }));
