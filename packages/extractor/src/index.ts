import { randomUUID } from "node:crypto";
import type { Page } from "playwright";
import { viewport } from "@stylenome/contracts";
import { readMetadata } from "@stylenome/crawler";
import {
  maxElements,
  properties,
  snapshotSchema,
} from "@stylenome/design-schema";

export interface Extractor<TInput, TOutput> {
  readonly id: string;
  readonly version: string;
  extract(
    input: TInput,
    context: { sourceUrl: string; signal: AbortSignal },
  ): Promise<TOutput>;
}

export const computedStyles = {
  id: "chromium-computed-style",
  version: "1",
  async extract(
    page: Page,
    { sourceUrl, signal }: { sourceUrl: string; signal: AbortSignal },
  ) {
    signal.throwIfAborted();
    const observations = await page.evaluate(
      ({ maxElements, properties, sourceUrl }) => {
        const walker = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_ELEMENT,
        );
        const rows = [];
        let node: Node | null = walker.currentNode;
        let kept = 0;
        for (
          let visited = 0;
          node instanceof Element && visited < 5000 && kept < maxElements;
          visited++, node = walker.nextNode()
        ) {
          const bounds = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          if (
            bounds.width <= 0 ||
            bounds.height <= 0 ||
            style.visibility !== "visible" ||
            !node.checkVisibility({ opacityProperty: true })
          )
            continue;
          kept++;
          const path = [];
          for (
            let element: Element | null = node;
            element && element !== document.documentElement;
            element = element.parentElement
          ) {
            let index = 1;
            for (
              let sibling = element.previousElementSibling;
              sibling;
              sibling = sibling.previousElementSibling
            )
              index++;
            path.unshift(`${element.localName}:nth-child(${index})`);
          }
          for (const property of properties) {
            const value = style.getPropertyValue(property).trim();
            if (!value || value.length > 512) continue;
            rows.push({
              id: `${visited}:${property}`,
              classification: "observed",
              method: "chromium-computed-style",
              extractorVersion: "1",
              sourceUrl,
              selector: "html > " + path.join(" > "),
              tag: node.localName,
              property,
              value,
              bounds: {
                x: bounds.x,
                y: bounds.y,
                width: bounds.width,
                height: bounds.height,
              },
            });
          }
        }
        return rows;
      },
      { maxElements, properties, sourceUrl },
    );
    const metadata = readMetadata(await page.content(), sourceUrl);
    const screenshot = await page.screenshot({
      animations: "disabled",
      timeout: 8_000,
    });
    signal.throwIfAborted();
    const snapshot = snapshotSchema.parse({
      id: randomUUID(),
      sourceUrl,
      viewport,
      theme: "light",
      capturedAt: new Date().toISOString(),
      metadata,
      observations,
    });
    return { snapshot, screenshot };
  },
} satisfies Extractor<
  Page,
  { snapshot: import("@stylenome/design-schema").Snapshot; screenshot: Buffer }
>;
