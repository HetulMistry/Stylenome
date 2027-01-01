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

export function Activity({ panel }: { panel: AdminPanel }) {
  const emails = new Map(panel.users.map(({ id, email }) => [id, email]));
  const items = panel.activity.map(({ action, userId, at }, index) => ({
    key: String(index),
    action: actions[action],
    userId,
    email: userId && emails.get(userId),
    at,
  }));
  return (
    <>
      <p className="admin-note">The last 500 successful admin actions.</p>
      <FilteredTable
        noun="action"
        hint="Search action, email or user ID"
        head={["Action", "Account", "When"]}
        items={items}
        empty="No admin actions yet."
        search={({ action, email, userId }) =>
          `${action} ${email ?? ""} ${userId ?? ""}`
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
        row={({ key, action, userId, email, at }) => ({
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
              "Owner"
            ),
            <time dateTime={at}>{date.format(new Date(at))}</time>,
          ],
        })}
      />
    </>
  );
}
