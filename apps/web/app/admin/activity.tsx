import type { AdminEvent, AdminPanel } from "@stylenome/api-client";
import { date } from "../dashboard/shared";
import { FilteredTable } from "./table";

const actions: Record<AdminEvent["action"], string> = {
  login: "Admin logged in",
  exit: "Admin logged out",
  logout: "Ended all sessions",
  revoke: "Ended one session",
  ban: "Banned user",
  unban: "Lifted ban",
  warn: "Warned user",
  withdraw: "Withdrew warning",
  note: "Changed note",
  stop: "Stopped scan",
  unshare: "Stopped sharing",
  unrepeat: "Stopped repeated scan",
  remove: "Deleted design",
  site: "Changed site controls",
  delete: "Deleted user",
};

/** What the same actions mean for logins to the panel itself. */
const panelActions: typeof actions = {
  ...actions,
  logout: "Ended other admin sessions",
  revoke: "Ended an admin session",
};

export function Activity({ panel }: { panel: AdminPanel }) {
  const emails = new Map(panel.users.map(({ id, email }) => [id, email]));
  const items = panel.activity.map(({ action, userId, by, at }, index) => ({
    key: String(index),
    action: (userId ? actions : panelActions)[action],
    userId,
    by,
    email: userId && emails.get(userId),
    at,
  }));
  return (
    <>
      <p className="admin-note">The last 500 successful admin actions.</p>
      <FilteredTable
        noun="action"
        hint="Search action, email or user ID"
        head={["Action", "Account", "Admin", "When"]}
        items={items}
        empty="No admin actions yet."
        search={({ action, email, userId, by }) =>
          `${action} ${email ?? ""} ${userId ?? ""} ${by ?? ""}`
        }
        groups={{ account: "Account changes", admin: "Admin access" }}
        group={({ userId }) => (userId ? "account" : "admin")}
        sorts={[
          { label: "Newest first" },
          {
            label: "Oldest first",
            compare: (a, b) => a.at.localeCompare(b.at),
          },
        ]}
        row={({ key, action, userId, email, by, at }) => ({
          key,
          name: action,
          cells: [
            userId ? (
              email ? (
                <a href={`?tab=users&user=${encodeURIComponent(userId)}`}>
                  {email}
                </a>
              ) : (
                <>
                  Deleted account<small>{userId}</small>
                </>
              )
            ) : (
              "Admin panel"
            ),
            by ?? "Owner",
            <time dateTime={at}>{date.format(new Date(at))}</time>,
          ],
        })}
      />
    </>
  );
}
