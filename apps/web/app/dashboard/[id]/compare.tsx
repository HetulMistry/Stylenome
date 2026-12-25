import { useQuery } from "@tanstack/react-query";
import type { DesignComparison, LibraryDetail } from "@stylenome/api-client";
import { useState } from "react";
import { api } from "../../../lib/api";
import { explain } from "../../account";
import { Button } from "../../ui/button";
import { Select } from "../../ui/select";
import { date } from "../shared";
import "./compare.css";

type Change = DesignComparison["changes"][number];

const site = (url: string | null) =>
  url && URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "";

export function Comparison({ item }: { item: LibraryDetail }) {
  const library = useQuery({ queryKey: ["library"], queryFn: api.library });
  const [chosen, setChosen] = useState("");
  const others = (library.data ?? [])
    .filter(({ id, kind, link }) => id !== item.id && kind === "scan" && link)
    // Earlier scans of the same website are the likely choice.
    .sort(
      (a, b) =>
        Number(site(b.url) === site(item.url)) -
        Number(site(a.url) === site(item.url)),
    );
  const options = [
    ...(
      item.versions ??
      (item.previousAt ? [{ id: "previous", capturedAt: item.previousAt }] : [])
    ).map(({ id, capturedAt }) => ({
      value: id,
      label: `${id === "previous" ? "Before the last rescan" : "Earlier version"}, ${date.format(new Date(capturedAt))}`,
    })),
    ...others.map(({ id, name, createdAt }) => ({
      value: id,
      label: `${name}, ${date.format(new Date(createdAt))}`,
    })),
  ];
  const comparison = useQuery({
    // A rescan changes either side, so both dates are part of the key.
    queryKey: ["library", item.id, "compare", chosen, item.previousAt],
    queryFn: () => api.compareScans(item.id, chosen),
    enabled: Boolean(chosen),
    retry: false,
  });

  return (
    <section className="block comparison" aria-labelledby="compare">
      <h2 id="compare">Token drift</h2>
      {library.error && !options.length ? (
        <p role="alert">{explain(library.error)}</p>
      ) : !options.length ? (
        <p>
          {library.isPending
            ? "Loading your scans"
            : "Rescan this website to see which tokens changed since this scan"}
        </p>
      ) : (
        <div className="comparison-choice">
          <label htmlFor="compare-with">Compare with an earlier scan</label>
          <Select
            id="compare-with"
            value={chosen}
            options={options}
            onChange={setChosen}
          />
        </div>
      )}
      {comparison.error ? (
        <p role="alert">{explain(comparison.error)}</p>
      ) : chosen && !comparison.data ? (
        <p role="status">Comparing the scans</p>
      ) : (
        comparison.data && <Report key={chosen} report={comparison.data} />
      )}
    </section>
  );
}

function Report({ report }: { report: DesignComparison }) {
  const [all, setAll] = useState(false);
  const { before, after, changes, unchanged, notes, visual } = report;
  const drift = changes.filter((change) => change.drift);
  const minor = changes.length - drift.length;
  const shown = all ? changes : drift;
  const groups = [...new Set(shown.map(({ group }) => group))];
  const shots = after.screenshots.flatMap((shot) => {
    const earlier = before.screenshots.find(
      ({ path, width }) => path === shot.path && width === shot.width,
    );
    const change = visual?.find(
      ({ path, width }) => path === shot.path && width === shot.width,
    );
    return earlier ? [{ earlier, shot, change }] : [];
  });
  shots.sort((a, b) => (b.change?.changed ?? 0) - (a.change?.changed ?? 0));
  const different = shots.filter(({ change }) => change?.changed).length;
  const captured = (scan: DesignComparison["before"]) =>
    date.format(new Date(scan.capturedAt));

  return (
    <>
      <p role="status">
        {drift.length === 0
          ? "No token drift"
          : `${drift.length} ${drift.length === 1 ? "token" : "tokens"} drifted`}
        {`, ${minor} smaller ${minor === 1 ? "difference" : "differences"}, ${unchanged} unchanged`}
      </p>
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
      {minor > 0 && (
        <Button
          variant="outline"
          size="sm"
          aria-pressed={all}
          onClick={() => setAll(!all)}
        >
          Show smaller differences
        </Button>
      )}
      {shown.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Token</th>
              <th scope="col">Before, {captured(before)}</th>
              <th scope="col">After, {captured(after)}</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group}>
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  {group}
                </th>
              </tr>
              {shown
                .filter((change) => change.group === group)
                .map((change) => (
                  <Row key={`${change.kind} ${change.token}`} change={change} />
                ))}
            </tbody>
          ))}
        </table>
      )}
      {shots.length > 0 && (
        <details>
          <summary>
            Compare {shots.length}{" "}
            {shots.length === 1 ? "screenshot" : "screenshots"}
            {Boolean(visual?.length) &&
              `, ${different} ${different === 1 ? "looks" : "look"} different`}
          </summary>
          <ul className="shot-pairs">
            {shots.map(({ earlier, shot, change }) => (
              <li key={shot.url}>
                <h3>
                  {shot.path} at {shot.width}px
                  {change && (
                    <small>
                      {change.changed
                        ? `${Math.max(0.1, 100 * change.changed).toFixed(1)}% of the page looks different`
                        : "No visible change"}
                    </small>
                  )}
                </h3>
                {[
                  { label: "Before", url: earlier.url },
                  { label: "After", url: shot.url },
                ].map(({ label, url }) => (
                  <a key={label} href={url} target="_blank" rel="noreferrer">
                    <span className="shot-frame">
                      <span>
                        <img
                          src={url}
                          alt={`${label}: ${shot.path} at ${shot.width} pixels wide`}
                          loading="lazy"
                        />
                        {label === "After" &&
                          change?.regions.map((region, i) => (
                            <i
                              key={i}
                              aria-hidden="true"
                              style={{
                                left: `${100 * region.left}%`,
                                top: `${100 * region.top}%`,
                                width: `${100 * region.width}%`,
                                height: `${100 * region.height}%`,
                              }}
                            />
                          ))}
                      </span>
                    </span>
                    <small>{label}</small>
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Row({ change }: { change: Change }) {
  const { token, difference, drift, before, after, evidence } = change;
  return (
    <tr>
      <th scope="row">
        {token}
        {difference && <small>{difference}</small>}
        {!drift && <small>Smaller difference</small>}
      </th>
      <Value label="Before" value={before} evidence={evidence.before} />
      <Value label="After" value={after} evidence={evidence.after} />
    </tr>
  );
}

function Value({
  label,
  value,
  evidence,
}: {
  label: string;
  value: string | null;
  evidence: Change["evidence"]["before"];
}) {
  return (
    <td data-label={label}>
      <div>
        {value === null ? (
          <span>Not found</span>
        ) : (
          <code>
            {/^#[\da-f]{6}$/.test(value) && (
              <i aria-hidden="true" style={{ backgroundColor: value }} />
            )}
            {value}
          </code>
        )}
        {evidence?.uses != null && (
          <small>
            {evidence.uses} {evidence.uses === 1 ? "element" : "elements"}
          </small>
        )}
        {evidence?.seen.map((place) => (
          <small key={place}>{place}</small>
        ))}
      </div>
    </td>
  );
}
