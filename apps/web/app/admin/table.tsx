import { Search } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ago, date, plural } from "../dashboard/shared";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import "../dashboard/[id]/compare.css";

export const When = ({ at, none }: { at: string | null; none: string }) =>
  at ? (
    <time dateTime={at} title={date.format(new Date(at))}>
      {ago(at)}
    </time>
  ) : (
    none
  );

const pageSize = 20;

interface TableProps<T> {
  noun: string;
  hint: string;
  head: string[];
  items: T[];
  search: (item: T) => string;
  groups: Record<string, string>;
  group: (item: T) => string;
  sorts: { label: string; compare?: (a: T, b: T) => number }[];
  row: (item: T) => { key: string; name: ReactNode; cells: ReactNode[] };
  empty: string;
}

export function FilteredTable<T>({
  noun,
  hint,
  head,
  items,
  search,
  groups,
  group,
  sorts,
  row,
  empty,
}: TableProps<T>) {
  const [filter, setFilter] = useState(
    () => new URLSearchParams(location.search).get("q") ?? "",
  );
  const [choice, setChoice] = useState(() => {
    const status = new URLSearchParams(location.search).get("status");
    return status && Object.hasOwn(groups, status) ? status : "";
  });
  const [order, setOrder] = useState(0);
  const [page, setPage] = useState(0);
  const wanted = filter.trim().toLowerCase();
  const matching = items.filter(
    (item) => !wanted || search(item).toLowerCase().includes(wanted),
  );
  const shown = choice
    ? matching.filter((item) => group(item) === choice)
    : matching;
  const compare = sorts[order]?.compare;
  if (compare) shown.sort(compare);
  const pages = Math.ceil(shown.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const start = current * pageSize;
  const filtered = choice || wanted;
  return (
    <section className="comparison admin-table">
      <fieldset className="admin-filters">
        <legend className="sr-only">Filter by {noun} status</legend>
        {Object.entries({ "": "All", ...groups }).map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name={noun}
              aria-label={value ? `${label} only` : "All"}
              checked={value === choice}
              onChange={() => {
                setPage(0);
                setChoice(value);
              }}
            />
            {label}
            <span>
              {(value
                ? matching.filter((item) => group(item) === value).length
                : matching.length
              ).toLocaleString("en")}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="design-tools">
        <label className="design-filter">
          <Search aria-hidden />
          <input
            type="search"
            className="filter"
            aria-label={`Filter ${noun}s`}
            placeholder={hint}
            value={filter}
            onChange={(event) => {
              setPage(0);
              setFilter(event.target.value);
            }}
          />
        </label>
        <Select
          id="admin-sort"
          label={`Sort ${noun}s`}
          value={order}
          options={sorts.map(({ label }, value) => ({ label, value }))}
          onChange={(value) => {
            setPage(0);
            setOrder(value);
          }}
        />
        {filtered && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFilter("");
              setChoice("");
              setPage(0);
            }}
          >
            Clear filters
          </Button>
        )}
        <p role="status">
          {pages > 1
            ? `${start + 1}–${Math.min(start + pageSize, shown.length)} of ${plural(shown.length, noun)}`
            : filtered
              ? `${shown.length} of ${plural(items.length, noun)}`
              : plural(items.length, noun)}
        </p>
      </div>
      {shown.length > 0 ? (
        <table>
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
            {shown
              .slice(start, start + pageSize)
              .map(row)
              .map(({ key, name, cells }) => (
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
      ) : (
        <p className="mt-6">
          {!items.length
            ? empty
            : wanted
              ? `No ${noun} matches this search.`
              : `No ${noun} matches this filter.`}
        </p>
      )}
      {pages > 1 && (
        <nav className="admin-pages" aria-label={`${noun} pages`}>
          <Button
            size="sm"
            variant="outline"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </Button>
          <span>
            {current + 1} of {pages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={current + 1 >= pages}
            onClick={() => setPage(current + 1)}
          >
            Next
          </Button>
        </nav>
      )}
    </section>
  );
}
