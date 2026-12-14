/**
 * Runs inside the scanned page and reads every piece of text it holds, shown or
 * not. Playwright serialises the function, so it must stay self-contained.
 */
export function extractPage() {
  const lines: string[] = [];
  const attributes = new Set<string>();
  const links = new Map<string, string>();
  let line = "";
  const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
  const flush = () => {
    const value = tidy(line);
    if (value) lines.push(value);
    line = "";
  };
  const inline = new Set(
    "a abbr b bdi bdo cite code data dfn em i kbd mark q s samp small span strong sub sup time u var font label del ins tspan".split(
      " ",
    ),
  );
  const pseudo = (element: Element, which: "::before" | "::after") => {
    const content = getComputedStyle(element, which).content;
    const text = /^"(.*)"$/s.exec(content)?.[1];
    // Private-use characters are icon glyphs, not writing.
    if (text && !/[-]/.test(text)) line += text;
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      line += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      node.childNodes.forEach(walk);
      return;
    }
    const element = node as Element;
    const tag = element.localName;
    if (tag === "script" || tag === "style") return;
    if (tag === "br") return flush();
    if (tag === "noscript") {
      flush();
      // With scripts on, the content of noscript is one string of markup.
      const fallback = document.implementation.createHTMLDocument("");
      try {
        fallback.body.innerHTML = element.textContent ?? "";
        walk(fallback.body);
      } catch {
        line += element.textContent ?? "";
      }
      return flush();
    }

    for (const name of ["alt", "title", "aria-label", "placeholder"]) {
      const value = tidy(element.getAttribute(name) ?? "");
      if (value) attributes.add(value);
    }
    if (
      element instanceof HTMLInputElement &&
      !["password", "hidden"].includes(element.type)
    ) {
      const value = tidy(element.value);
      if (value) attributes.add(value);
    }
    const href = element.getAttribute("href");
    if (href !== null && (tag === "a" || tag === "area")) {
      try {
        const target = new URL(href, document.baseURI).href;
        if (!links.get(target))
          links.set(target, tidy(element.textContent ?? "").slice(0, 200));
      } catch {
        // Not an address.
      }
    }

    const display = getComputedStyle(element).display;
    const block =
      display === "none" || !display
        ? !inline.has(tag)
        : !display.startsWith("inline") && display !== "contents";
    // Buttons set side by side, but not single animated letters.
    const spaced = !block && (element.textContent?.length ?? 0) > 1;
    if (block) flush();
    else if (spaced && display === "inline-block") line += " ";
    pseudo(element, "::before");
    if (element instanceof HTMLTemplateElement) walk(element.content);
    element.shadowRoot?.childNodes.forEach(walk);
    element.childNodes.forEach(walk);
    pseudo(element, "::after");
    if (block) flush();
    else if (spaced && display === "inline-block") line += " ";
  };
  if (document.body) walk(document.body);
  flush();

  const meta: [string, string][] = [];
  for (const tag of document.querySelectorAll("meta[content]")) {
    const name = tag.getAttribute("name") ?? tag.getAttribute("property");
    const content = tidy(tag.getAttribute("content") ?? "");
    if (name && content) meta.push([name, content]);
  }
  const recorded = Reflect.get(window, "__stylenomeText") as
    Set<string> | undefined;

  return {
    title: tidy(document.title),
    language: document.documentElement.lang,
    lines,
    attributes: [...attributes],
    meta,
    structured: Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
      (script) => (script.textContent ?? "").trim(),
    ).filter(Boolean),
    links: [...links].map(([href, text]) => ({ href, text })),
    recorded: [...(recorded ?? [])],
    canvases: document.querySelectorAll("canvas").length,
    images: document.images.length,
  };
}

export type Extraction = ReturnType<typeof extractPage>;

/**
 * Joins several readings of one page, such as before and after its tabs were
 * opened. Nothing seen once is dropped by a later reading.
 */
export function mergeExtractions(
  first: Extraction,
  ...others: Extraction[]
): Extraction {
  const merged = { ...first };
  for (const next of others) {
    const known = new Set(merged.lines);
    const attributes = new Set([...merged.attributes, ...next.attributes]);
    const links = new Map(
      [...next.links, ...merged.links].map((link) => [link.href, link]),
    );
    merged.title ||= next.title;
    merged.lines = [
      ...merged.lines,
      ...next.lines.filter((line) => !known.has(line)),
    ];
    merged.attributes = [...attributes];
    merged.links = [...links.values()];
    merged.structured = [
      ...new Set([...merged.structured, ...next.structured]),
    ];
    merged.meta = [
      ...new Map(
        [...merged.meta, ...next.meta].map((pair) => [pair.join("\n"), pair]),
      ).values(),
    ];
    merged.recorded = [...new Set([...merged.recorded, ...next.recorded])];
    merged.canvases = Math.max(merged.canvases, next.canvases);
    merged.images = Math.max(merged.images, next.images);
  }
  return merged;
}

/** Text that was on screen at some moment but is not in the final page. */
export function passingText({ lines, attributes, recorded }: Extraction) {
  const squash = (value: string) => value.replace(/\s+/g, "");
  const present = squash([...lines, ...attributes].join(""));
  const missing = recorded
    .filter((text) => !present.includes(squash(text)))
    .sort();
  // A typing effect leaves every half-written word; keep the finished one.
  return missing.filter((text, index) => !missing[index + 1]?.startsWith(text));
}

export interface ScrapedPage extends Extraction {
  url: string;
  status: number;
}

export function renderPage(page: ScrapedPage) {
  const list = (heading: string, values: string[]) =>
    values.length
      ? [`### ${heading}`, "", ...values.map((value) => `- ${value}`), ""]
      : [];
  const passing = passingText(page);
  return [
    `## ${page.title || page.url}`,
    "",
    `Address: ${page.url}`,
    "",
    ...page.lines,
    "",
    ...list("Text shown only for a moment", passing),
    ...list("Image descriptions, labels and field text", page.attributes),
    ...list(
      "Page metadata",
      page.meta.map(([name, value]) => `${name}: ${value}`),
    ),
    ...list("Structured data", page.structured),
    ...list(
      "Links",
      page.links.map(({ href, text }) => (text ? `${text} <${href}>` : href)),
    ),
  ].join("\n");
}
