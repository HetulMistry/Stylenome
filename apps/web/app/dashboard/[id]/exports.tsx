import type { DesignDownload, LibraryDetail } from "@stylenome/api-client";
import { Download } from "lucide-react";
import { api } from "../../../lib/api";
import { ComponentSample } from "./sample";
import "./exports.css";

const downloads: [DesignDownload, string][] = [
  ["tokens.json", "DTCG JSON"],
  ["tokens.css", "CSS variables"],
  ["figma-tokens.zip", "Figma variables"],
  ["penpot-tokens.json", "Penpot tokens"],
  ["storybook.zip", "Storybook stories"],
  ["brand-kit.zip", "Brand kit ZIP"],
];

export function FileList({
  files,
}: {
  files: { name: string; note?: string; href: string }[];
}) {
  return (
    <ul className="file-list">
      {files.map(({ name, note, href }) => (
        <li key={name}>
          <a href={href}>{name}</a>
          {note && <small>{note}</small>}
          <Download aria-hidden />
        </li>
      ))}
    </ul>
  );
}

export function DesignExports({ item }: { item: LibraryDetail }) {
  const assets = item.brand?.assets;
  const saved = assets?.filter((a) => a.file).length ?? 0;
  return (
    <section className="block design-exports" aria-labelledby="exports">
      <h2 id="exports">
        Design tokens {item.kind === "scan" && "and brand kit"}
      </h2>
      <p>
        Use semantic colors, typography and spacing in your design tools or
        stylesheet.
      </p>
      <FileList
        files={downloads
          .filter(([file]) => file !== "brand-kit.zip" || item.kind === "scan")
          .map(([file, name]) => ({
            name,
            note: file,
            href: api.designDownload(item.id, file),
          }))}
      />
      {assets?.length ? (
        <details>
          <summary>
            Brand assets · {saved} of {assets.length} captured as PNG
          </summary>
          <p>
            The ZIP includes both token files and a source manifest. PNGs show
            the assets as rendered on the page.
          </p>
          {assets.map((asset, i) => (
            <div className="asset-source" key={i}>
              <strong>{asset.kind}</strong>
              {asset.url && /^https?:\/\//i.test(asset.url) ? (
                <a
                  className="text-link"
                  href={asset.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {asset.url}
                </a>
              ) : (
                <span>
                  {asset.alt || "Embedded image"} on {asset.page}
                </span>
              )}
              <span>{asset.file ? "PNG" : "Source only"}</span>
            </div>
          ))}
        </details>
      ) : item.kind === "scan" ? (
        <p>
          {assets
            ? "No brand images found. The kit contains tokens and a source manifest."
            : "Rescan to collect brand images and compare component states across widths."}
        </p>
      ) : null}
    </section>
  );
}

export function ComponentComparison({ item }: { item: LibraryDetail }) {
  const data = item.components;
  if (!data) return null;
  const views = data.breakpoints?.some((v) => v.width === item.desktopWidth)
    ? data.breakpoints
    : [
        { width: item.desktopWidth, components: data.components },
        ...(data.breakpoints ?? []),
      ];
  const kinds = [
    ...new Set(views.flatMap((v) => v.components.map((g) => g.kind))),
  ];
  return (
    <section className="block design-exports" aria-labelledby="variants">
      <h2 id="variants">Component variants</h2>
      <p>
        {!kinds.length
          ? "No components detected."
          : views.length > 1
            ? "Compare computed styles and matching CSS rules. Variants are ranked by frequency within each width. Each width covers the same sample of up to four pages."
            : "Only default styles are available for this design."}
      </p>
      <div className="component-list">
        {kinds.map((kind) => {
          const groups = views.map((v) =>
            v.components.find((g) => g.kind === kind),
          );
          const states = [
            ...new Set(
              groups.flatMap(
                (g) =>
                  g?.variants.flatMap(
                    (v) => v.states?.map((s) => s.state) ?? [],
                  ) ?? [],
              ),
            ),
          ];
          // The widest view has the most common styles of the site.
          const variants = groups.find((g) => g?.variants.length)?.variants;
          return (
            <article key={kind}>
              {variants && (
                <ComponentSample
                  kind={kind}
                  variants={variants}
                  colors={item.colors}
                  families={item.foundations?.families}
                />
              )}
              <details>
                <summary>
                  {kind} ·{" "}
                  {views
                    .map(
                      (v, i) =>
                        (v.width ? v.width + "px" : "Default") +
                        " (" +
                        (groups[i]?.variants.length ?? 0) +
                        ")",
                    )
                    .join(" · ")}
                </summary>
                <div
                  className="variant-grid"
                  style={{
                    gridTemplateColumns:
                      "repeat(" + views.length + ", minmax(0,1fr))",
                  }}
                >
                  {views.map(({ width }, i) => (
                    <div key={i}>
                      <h3>{width ? width + " px" : "Default"}</h3>
                      {groups[i]?.variants.map((variant, j) => (
                        <div key={j} className="variant-sample">
                          <strong>
                            Variant {j + 1} · {variant.count}×
                          </strong>
                          <dl>
                            {Object.entries(variant.style).map(
                              ([property, value]) => (
                                <div key={property}>
                                  <dt>{property}</dt>
                                  <dd>{value}</dd>
                                </div>
                              ),
                            )}
                          </dl>
                          {states.map((state) => {
                            const matches = variant.states?.filter(
                              (s) => s.state === state,
                            );
                            return (
                              <div key={state}>
                                <strong>:{state}</strong>
                                {matches?.length ? (
                                  matches.map((rule, k) => (
                                    <code key={k}>
                                      {rule.selector}{" "}
                                      {"{ " + rule.declarations + " }"}
                                    </code>
                                  ))
                                ) : (
                                  <p>No matching rule</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )) ?? <p>Not observed</p>}
                    </div>
                  ))}
                </div>
              </details>
            </article>
          );
        })}
      </div>
    </section>
  );
}
