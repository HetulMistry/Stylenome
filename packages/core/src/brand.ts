import { createHash } from "node:crypto";
import type { BrandAsset } from "@stylenome/dna";
import type { Page } from "./visit.js";

// Use Chromium's rendered pixels. Never fetch discovered URLs or ship active SVG.
export class BrandCapture {
  readonly assets: BrandAsset[] = [];
  readonly files: { file: string; bytes: Buffer }[] = [];
  private seen = new Set<string>();
  private remaining = 8 * 1024 * 1024;
  private attempts = 16;

  async read(page: Page, path: string) {
    if (this.assets.length >= 40) return;
    const candidates = await page.evaluate(() => {
      const result = [];
      for (const el of Array.from(
        document.querySelectorAll(
          "img,svg,link[rel~=icon],meta[property='og:image']",
        ),
      ).slice(0, 400)) {
        const image = el instanceof HTMLImageElement;
        const meta = el instanceof HTMLMetaElement;
        const icon = el instanceof HTMLLinkElement;
        const raw = image
          ? el.currentSrc || el.src
          : meta
            ? el.content
            : icon
              ? el.href
              : "";
        let url = null;
        if (raw) {
          try {
            const u = new URL(raw, document.baseURI);
            if (
              /^https?:$/.test(u.protocol) &&
              !u.username &&
              !u.password &&
              u.href.length <= 2048
            )
              url = u.href;
          } catch {
            continue;
          }
        }
        const alt = (
          image
            ? el.alt
            : el.getAttribute("aria-label") ||
              el.querySelector("title")?.textContent ||
              ""
        ).slice(0, 160);
        const logo =
          /logo|wordmark|brand/i.test(
            [
              raw.slice(0, 300),
              alt,
              el.id,
              el.getAttribute("class"),
              el.parentElement?.getAttribute("class"),
            ].join(" "),
          ) || Boolean(el.closest("header a[href='/'],nav a[href='/']"));
        if (!image && !icon && !meta && !logo) continue;
        const rect = el.getBoundingClientRect();
        const width = Math.round(rect.width),
          height = Math.round(rect.height);
        if (
          meta || icon
            ? !url
            : !width ||
              !height ||
              !el.checkVisibility() ||
              (image && !el.naturalWidth)
        )
          continue;
        const kind = icon
          ? ("favicon" as const)
          : meta
            ? ("social" as const)
            : logo
              ? ("logo" as const)
              : ("image" as const);
        result.push({
          kind,
          url,
          alt,
          width,
          height,
          x: Math.round(rect.left + scrollX),
          y: Math.round(rect.top + scrollY),
        });
      }
      return result
        .sort(
          (a, b) =>
            Number(b.kind === "logo") - Number(a.kind === "logo") ||
            b.width * b.height - a.width * a.height,
        )
        .slice(0, 40);
    });
    for (const { x, y, ...info } of candidates) {
      if (this.assets.length >= 40) break;
      const key =
        info.url ??
        [
          info.kind,
          info.alt,
          info.width,
          info.height,
          info.kind === "logo" ? "" : path + y,
        ].join("|");
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      const asset: BrandAsset = {
        ...info,
        page: path.slice(0, 200),
        file: null,
      };
      this.assets.push(asset);
      const { width, height } = info;
      if (
        this.attempts <= 0 ||
        this.remaining <= 0 ||
        width < 1 ||
        height < 1 ||
        width > 2048 ||
        height > 2048 ||
        x < 0 ||
        y < 0 ||
        y > 12000
      )
        continue;
      this.attempts--;
      const bytes = await page
        .screenshot({
          type: "png",
          fullPage: true,
          clip: { x, y, width, height },
          timeout: 1500,
        })
        .catch(() => null);
      if (!bytes || bytes.length > this.remaining) continue;
      asset.file =
        "brand-" +
        createHash("sha256").update(bytes).digest("hex").slice(0, 24) +
        ".png";
      if (this.files.some((f) => f.file === asset.file)) continue;
      this.remaining -= bytes.length;
      this.files.push({ file: asset.file, bytes });
    }
  }
}
