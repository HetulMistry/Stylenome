import type { LibraryDetail } from "@stylenome/api-client";
import { useState } from "react";
import { Button } from "../../ui/button";
import { Select } from "../../ui/select";

type Pages = NonNullable<LibraryDetail["themes"]>["pages"];
type Values = Record<string, string>;

function Comparison({
  title,
  before,
  after,
  changesOnly = false,
}: {
  title: string;
  before?: Values | undefined;
  after: Values;
  changesOnly?: boolean;
}) {
  const keys = [
    ...new Set([...Object.keys(after), ...Object.keys(before ?? {})]),
  ].filter((key) => !changesOnly || before?.[key] !== after[key]);
  if (!keys.length)
    return (
      <p>
        {title} · {changesOnly ? "No changes" : "None observed"}
      </p>
    );
  return (
    <details>
      <summary>
        {title} ({keys.length})
      </summary>
      <dl>
        {keys.map((key) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>
              {before && before[key] !== after[key] && (
                <>
                  <del>{before[key] ?? "Not observed"}</del>
                  {" → "}
                </>
              )}
              <code>{after[key] ?? "Not observed"}</code>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Variants({ page }: { page: Pages[number] }) {
  const [selection, choose] = useState(0);
  const base = page.variants[0]!;
  const current = page.variants[selection] ?? base;
  const compare = current !== base;
  const previous = compare ? base : undefined;
  return (
    <>
      {page.variants.length > 1 ? (
        <div className="row" role="group" aria-label="Theme">
          {page.variants.map((variant, i) => (
            <Button
              key={variant.trigger}
              variant={current === variant ? "default" : "outline"}
              size="sm"
              aria-pressed={current === variant}
              onClick={() => choose(i)}
            >
              {variant.name}
            </Button>
          ))}
        </div>
      ) : (
        <p>No alternate theme changed the sampled styles</p>
      )}
      <p aria-live="polite">
        <code>{current.trigger}</code>
        {compare ? " compared with Default" : ""}
      </p>
      <ul className="swatches">
        {current.colors.map(({ role, hex, uses }) => {
          const original =
            role === "other"
              ? undefined
              : previous?.colors.find((c) => c.role === role)?.hex;
          return (
            <li key={hex}>
              <span
                style={{
                  backgroundColor: hex,
                  ...(original && original !== hex
                    ? {
                        backgroundImage:
                          "linear-gradient(90deg," +
                          original +
                          " 30%,transparent 30%)",
                      }
                    : {}),
                }}
              />
              <b>{role}</b>
              <code>
                {original && original !== hex && (
                  <>
                    <del>{original}</del>
                    {" → "}
                  </>
                )}
                {hex}
              </code>
              <small>
                {uses} {uses === 1 ? "use" : "uses"}
              </small>
            </li>
          );
        })}
      </ul>
      <div key={current.trigger}>
        {compare && (
          <Comparison
            title="Style changes"
            before={base.styles}
            after={current.styles}
            changesOnly
          />
        )}
        {compare && (
          <Comparison
            title="Theme switch transitions"
            after={current.transitions}
          />
        )}
        <Comparison
          title="Animations and transitions"
          before={previous?.motion}
          after={current.motion}
        />
        <Comparison
          title="Reduced motion changes"
          before={current.motion}
          after={current.reduced}
          changesOnly
        />
        <Comparison
          title="Computed styles and variables"
          after={current.styles}
        />
      </div>
      {current.truncated && <p>Showing a sample of styles and motion</p>}
      {page.notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </>
  );
}

export function Themes({ pages }: { pages: Pages }) {
  const [index, setIndex] = useState(0);
  const page = pages[index] ?? pages[0];
  return (
    <section className="block theme-report" aria-labelledby="themes">
      <h2 id="themes">Themes</h2>
      {page ? (
        <>
          <div className="row">
            <label htmlFor="theme-page">Desktop page</label>
            {pages.length > 1 ? (
              <Select
                id="theme-page"
                value={pages.indexOf(page)}
                onChange={setIndex}
                options={pages.map(({ path }, value) => ({
                  label: path,
                  value,
                }))}
              />
            ) : (
              <code>{page.path}</code>
            )}
          </div>
          <Variants key={page.path} page={page} />
        </>
      ) : (
        <p>Theme comparison was unavailable for this scan</p>
      )}
    </section>
  );
}
