import type { AdminPanel } from "@stylenome/api-client";
import { useState } from "react";
import { dayLabel } from "../dashboard/usage";
import { Button } from "../ui/button";
import { ManageDesign } from "./design";
import { dayOf, lastDays, stateOf, states } from "./stats";
import { FilteredTable, When } from "./table";

export function Scans({ panel }: { panel: AdminPanel }) {
  const [managed, setManaged] = useState<string | null>(null);
  const mashups = new Set(panel.mashups.map(({ id }) => id));
  const all = [...panel.scans, ...panel.mashups];
  const design = all.find(({ id }) => id === managed);
  const emails = new Map(panel.users.map(({ id, email }) => [id, email]));
  const query = new URLSearchParams(location.search);
  const user = query.get("user");
  const day = /^\d{4}-\d\d-\d\d$/.exec(query.get("day") ?? "")?.[0];
  const days = [7, 30, 90].find((days) => String(days) === query.get("days"));
  const since = days && lastDays(days)[0]!;
  // A day comes from a chart, and charts count scans only.
  const scans = (day || since ? panel.scans : all).filter(
    ({ userId, at }) =>
      (!user || userId === user) &&
      (!day || dayOf(at) === day) &&
      (!since || dayOf(at) >= since),
  );
  const only = [
    user && (emails.get(user) ?? "Unknown account"),
    day && dayLabel(day),
    days && `Last ${days} days`,
  ].filter(Boolean);
  return (
    <>
      <p className="admin-note">
        {only.length > 0 && (
          <>
            {only.join(", ")} · <a href="?tab=scans">Show all designs</a> ·{" "}
          </>
        )}
        Each design with its latest scan. One that finished with a problem is
        under “With warnings”. To find a reported design, search for its share
        link.
      </p>
      <FilteredTable
        noun="design"
        hint="Website, email, issue or share link"
        head={["Website", "User", "Status", "Tool calls", "When", "Actions"]}
        empty={
          only.length ? "No designs here." : "Nobody has scanned a website yet."
        }
        items={scans}
        groups={{ ...states, mashup: "Mashups" }}
        group={(scan) => (mashups.has(scan.id) ? "mashup" : stateOf(scan))}
        search={({ site, userId, failure, link }) =>
          [
            site || "Mashup",
            emails.get(userId),
            failure,
            link,
            link?.replace(/DESIGN\.md$/, "mcp"),
          ].join(" ")
        }
        sorts={[
          {
            label: "Newest first",
            compare: (a, b) => b.at.localeCompare(a.at),
          },
          {
            label: "Oldest first",
            compare: (a, b) => a.at.localeCompare(b.at),
          },
          {
            label: "Website A–Z",
            compare: (a, b) => a.site.localeCompare(b.site, "en"),
          },
          { label: "Most tool calls", compare: (a, b) => b.calls - a.calls },
        ]}
        row={(scan) => ({
          key: scan.id,
          name: (
            <>
              {scan.site || "Mashup"}
              {(scan.link || scan.repeats) && (
                <small>
                  {[
                    scan.link && "Shared",
                    scan.repeats && `Repeats every ${scan.repeats}`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </small>
              )}
            </>
          ),
          cells: [
            emails.has(scan.userId) ? (
              <a href={`?tab=users&user=${encodeURIComponent(scan.userId)}`}>
                {emails.get(scan.userId)}
              </a>
            ) : (
              "Unknown account"
            ),
            <>
              <i data-state={stateOf(scan)} />
              {states[stateOf(scan)]}
              {scan.failure && <small>{scan.failure}</small>}
            </>,
            scan.calls.toLocaleString("en"),
            <When at={scan.at} none="" />,
            <Button
              size="sm"
              variant="outline"
              aria-label={`Manage ${scan.site || "mashup"} of ${emails.get(scan.userId) ?? "unknown account"}`}
              aria-haspopup="dialog"
              onClick={() => setManaged(scan.id)}
            >
              Manage
            </Button>,
          ],
        })}
      />
      {design && (
        <ManageDesign
          key={design.id}
          design={design}
          panel={panel}
          onClose={() => setManaged(null)}
        />
      )}
    </>
  );
}
