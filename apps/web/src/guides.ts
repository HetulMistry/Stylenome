import type { MarkdownInstance } from "astro";
import type { GuideInfo } from "../lib/site";

export const guides = Object.values(
  import.meta.glob<MarkdownInstance<GuideInfo>>("./pages/guides/*.md", {
    eager: true,
  }),
).map(({ url, frontmatter, compiledContent, rawContent }) => ({
  path: `${url}/`,
  markdown: `${url}.md`,
  ...frontmatter,
  compiledContent,
  rawContent,
}));
