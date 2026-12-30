import { queryOptions, useQuery } from "@tanstack/react-query";
import type { Guide } from "../../lib/site";
import { explain } from "../account";
import "../reading.css";
import "./guides.css";
import { Helix } from "./shared";

export const guidesQuery = queryOptions({
  queryKey: ["guides"],
  queryFn: async (): Promise<Guide[]> => {
    const response = await fetch("/guides.json");
    if (!response.ok) throw new Error(`Guides answered ${response.status}`);
    return response.json();
  },
  // Written at build time, so they stay the same while the page is open.
  staleTime: Infinity,
});

const day = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
});

/** Each address change renders the tab again, so the open guide is read there. */
export function Guides() {
  const guides = useQuery(guidesQuery);
  if (guides.error) return <p role="alert">{explain(guides.error)}</p>;
  if (!guides.data)
    return (
      <p role="status">
        <Helix />
        Loading the guides
      </p>
    );
  const picked = new URLSearchParams(window.location.search).get("guide");
  const guide = guides.data.find(({ id }) => id === picked) ?? guides.data[0]!;
  return (
    <div className="guide-reader">
      <ul aria-label="All guides">
        {guides.data.map(({ id, name, title }) => (
          <li key={id}>
            <a
              href={`/dashboard?tab=guides&guide=${id}`}
              aria-current={id === guide.id ? "page" : undefined}
            >
              <strong>{name}</strong>
              <small>{title}</small>
            </a>
          </li>
        ))}
      </ul>
      <div className="reading" key={guide.id}>
        <h2 id="guide-title">{guide.title}</h2>
        <p className="lede">{guide.description}</p>
        <article
          aria-labelledby="guide-title"
          dangerouslySetInnerHTML={{ __html: guide.html }}
        />
        <p className="updated">
          Updated{" "}
          <time dateTime={guide.updated}>
            {day.format(new Date(guide.updated))}
          </time>
        </p>
      </div>
    </div>
  );
}
