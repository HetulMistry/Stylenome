import type { LibraryDetail } from "@stylenome/api-client";
import { useState } from "react";
import { Button } from "../../ui/button";
import { plural } from "../shared";
import "./compare.css";

type AuditData = NonNullable<LibraryDetail["audit"]>;
type LayoutData = NonNullable<LibraryDetail["layout"]>;
type Row = { key: string; name: React.ReactNode; cells: React.ReactNode[] };

function Table({
  head,
  rows,
  measures,
}: {
  head: string[];
  rows: Row[];
  /** Short values, which stay side by side on a phone. */
  measures?: boolean;
}) {
  return (
    <table data-measures={measures || undefined}>
      <thead>
        <tr>
          {head.map((label) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, name, cells }) => (
          <tr key={key}>
            <th scope="row">{name}</th>
            {cells.map((cell, i) => (
              <td key={i} data-label={head[i + 1]}>
                <div>{cell}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const few = 6;

export function Audit({ audit }: { audit: AuditData }) {
  const [all, setAll] = useState(false);
  const { pages, checkedPages, pagesWithProblems } = audit;
  const failures = pages.flatMap(({ path, contrast }) =>
    contrast.failures.map((failure, i) => ({ path, i, ...failure })),
  );
  const missing = pages.flatMap(({ path, focus }) =>
    (focus?.missing ?? []).map((selector) => ({ path, selector })),
  );
  return (
    <section className="block comparison" aria-labelledby="audit">
      <h2 id="audit">Accessibility</h2>
      <p>
        Automated checks found something to fix on {pagesWithProblems} of{" "}
        {plural(checkedPages, "page")}. Test with a keyboard and a screen reader
        too.
      </p>
      <Table
        measures
        head={["Page", "Text below AA", "Focus shown", "Images without alt"]}
        rows={(all ? pages : pages.slice(0, few)).map((page) => ({
          key: page.path,
          name: page.path,
          cells: [
            <>
              {page.contrast.failed} of {page.contrast.checked}
              {page.contrast.unmeasured > 0 && (
                <small>
                  {page.contrast.unmeasured} over pictures, not measured
                </small>
              )}
            </>,
            page.focus
              ? `${page.focus.visible} of ${page.focus.stops}`
              : "Not tested",
            <>
              {page.imagesMissingAlt} of {page.images}
              {page.unnamedButtons > 0 && (
                <small>
                  {plural(page.unnamedButtons, "button")} without a name
                </small>
              )}
            </>,
          ],
        }))}
      />
      {pages.length > few && (
        <Button
          variant="outline"
          size="sm"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${pages.length} pages`}
        </Button>
      )}
      {failures.length > 0 && (
        <details>
          <summary>
            See {plural(failures.length, "color pair")} below the required
            contrast
          </summary>
          <Table
            head={["Element", "Page", "Colors", "Contrast"]}
            rows={failures.map((failure) => ({
              key: `${failure.path} ${failure.i}`,
              name: <code>{failure.selector}</code>,
              cells: [
                failure.path,
                <code>
                  {[failure.text, failure.background].map((hex, i) => (
                    <i
                      key={i}
                      aria-hidden="true"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  {failure.text} on {failure.background}
                </code>,
                <>
                  {failure.ratio}
                  <small>
                    Needs {failure.required}, seen {failure.count}×
                  </small>
                </>,
              ],
            }))}
          />
        </details>
      )}
      {missing.length > 0 && (
        <details>
          <summary>
            See {plural(missing.length, "control")} without visible focus
          </summary>
          <Table
            head={["Element", "Page"]}
            rows={missing.map(({ path, selector }, i) => ({
              key: `${path} ${i}`,
              name: <code>{selector}</code>,
              cells: [path],
            }))}
          />
        </details>
      )}
    </section>
  );
}

export function Relationships({ layout }: { layout: LayoutData }) {
  const { grids, pairs, proximity } = layout;
  if (!grids.length && !pairs.length && !proximity) return null;
  return (
    <section className="block comparison" aria-labelledby="relationships">
      <h2 id="relationships">Layout relationships</h2>
      <p>
        How blocks sit next to each other, measured on{" "}
        {plural(layout.pages, "page")} in a {layout.width}px window
        {proximity &&
          `. Related text sits ${proximity.within}px apart and separate groups ${proximity.between}px`}
      </p>
      {pairs.length > 0 && (
        <Table
          measures
          head={["Blocks", "Space between", "How often"]}
          rows={pairs.map((pair) => ({
            key: `${pair.from} ${pair.to}`,
            name: `${pair.from} above ${pair.to}`,
            cells: [
              `${pair.gap}px`,
              <>
                {Math.round(pair.share * 100)}% of {pair.count}
                <small>{plural(pair.pages, "page")}</small>
              </>,
            ],
          }))}
        />
      )}
      {grids.length > 0 && (
        <Table
          measures
          head={["Grid", "Gap", "Seen"]}
          rows={grids.map((grid, i) => ({
            key: String(i),
            name: `${grid.columns} ${grid.even ? "equal" : "mixed"} columns, ${grid.width}px wide`,
            cells: [
              <>
                {grid.gap}px
                {grid.rowGap > 0 && <small>{grid.rowGap}px between rows</small>}
              </>,
              <>
                {grid.count}×<small>{plural(grid.pages, "page")}</small>
              </>,
            ],
          }))}
        />
      )}
    </section>
  );
}
