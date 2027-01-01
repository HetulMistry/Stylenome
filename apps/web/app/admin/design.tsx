import type {
  AdminDesignAction,
  AdminPanel,
  AdminScan,
} from "@stylenome/api-client";
import { useState } from "react";
import { Button } from "../ui/button";
import { api } from "./api";
import { ManageDialog, useAction } from "./dialog";
import { stateOf, states } from "./stats";

export function ManageDesign({
  design,
  panel: { users, site },
  onClose,
}: {
  design: AdminScan;
  panel: AdminPanel;
  onClose: () => void;
}) {
  const { act, pending, outcome } = useAction();
  const [deleting, setDeleting] = useState(false);
  const user = users.find(({ id }) => id === design.userId);
  const running = design.status === "queued" || design.status === "scanning";
  const run = (action: AdminDesignAction, done: string) =>
    act(() => api.adminDesign(design.id, action), done);
  const host = design.site.replace(/^www\./, "");
  const button = (label: string, onClick: () => void, danger = false) => (
    <Button
      size="sm"
      variant="outline"
      className={danger ? "danger" : ""}
      disabled={pending}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  return (
    <ManageDialog title={design.site || "Mashup"} onClose={onClose}>
      <p>
        {user ? (
          <a href={`?tab=users&user=${encodeURIComponent(user.id)}`}>
            {user.email}
          </a>
        ) : (
          "Unknown account"
        )}
        {design.site && ` · ${states[stateOf(design)]}`}
      </p>
      <ul className="mt-4">
        {running && (
          <li>
            <p>The user sees that you stopped it</p>
            {button("Stop scan", () => run("stop", "Scan stopped."))}
          </li>
        )}
        <li>
          {design.link ? (
            <>
              {user?.ban ? (
                <p>Shared, but hidden while the user is banned</p>
              ) : (
                <a href={design.link} target="_blank" rel="noreferrer">
                  Open shared design
                </a>
              )}
              {button("Stop sharing", () =>
                run("unshare", "The share link no longer works."),
              )}
            </>
          ) : (
            <p>Not shared</p>
          )}
        </li>
        {design.repeats && (
          <li>
            <p>Scanned again every {design.repeats}</p>
            {button("Stop repeating", () =>
              run("unrepeat", "It no longer repeats."),
            )}
          </li>
        )}
        {host && (
          <li>
            {site.blockedSites.includes(host) ? (
              <p>
                Nobody can scan this website. <a href="?tab=site">Change</a>
              </p>
            ) : (
              <>
                <p>Refuse every new scan of this website</p>
                {button("Block website", () =>
                  act(
                    () =>
                      api.adminSite({
                        blockedSites: [...site.blockedSites, host],
                      }),
                    "Website blocked.",
                  ),
                )}
              </>
            )}
          </li>
        )}
        <li>
          <p>
            {deleting
              ? "This cannot be undone"
              : "Delete it with its files and share link"}
          </p>
          <div className="row admin-confirm">
            {deleting && button("Keep it", () => setDeleting(false))}
            {button(
              deleting ? "Delete for good" : "Delete design",
              () => (deleting ? run("remove", "") : setDeleting(true)),
              true,
            )}
          </div>
        </li>
      </ul>
      {outcome}
    </ManageDialog>
  );
}
