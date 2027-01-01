import { useQuery } from "@tanstack/react-query";
import type { AdminPanel, AdminScan, AdminUser } from "@stylenome/api-client";
import { type ReactNode, useState } from "react";
import { explain } from "../account";
import { date, plural, Stats } from "../dashboard/shared";
import { DayChart } from "../dashboard/usage";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { adminKey, api } from "./api";
import { percent } from "./charts";
import { ManageDialog, useAction } from "./dialog";
import { dayOf, lastDays, stateOf, states, successRate } from "./stats";
import { FilteredTable, When } from "./table";

export function Users({ panel }: { panel: AdminPanel }) {
  const [managed, setManaged] = useState(() =>
    new URLSearchParams(location.search).get("user"),
  );
  const user = panel.users.find(({ id }) => id === managed);
  return (
    <>
      <FilteredTable
        noun="user"
        hint="Search name, email or note"
        head={["Name", "Email", "Joined", "Last login", "Designs", "Actions"]}
        empty="Nobody has signed up yet."
        items={panel.users}
        search={(user) => `${user.name} ${user.email} ${user.note}`}
        groups={{
          active: "Logged in",
          offline: "Logged out",
          banned: "Banned",
          warned: "Warned",
        }}
        group={(user) =>
          user.ban
            ? "banned"
            : user.warnings.length
              ? "warned"
              : user.sessions
                ? "active"
                : "offline"
        }
        sorts={[
          { label: "Newest first" },
          {
            label: "Name A–Z",
            compare: (a, b) => a.name.localeCompare(b.name, "en"),
          },
          { label: "Most designs", compare: (a, b) => b.designs - a.designs },
          {
            label: "Last login",
            compare: (a, b) =>
              (b.lastLoginAt ?? "").localeCompare(a.lastLoginAt ?? ""),
          },
          {
            label: "Most sessions",
            compare: (a, b) => b.sessions - a.sessions,
          },
        ]}
        row={(user) => ({
          key: user.id,
          name: (
            <>
              {user.name}
              {user.ban ? (
                <small className="text-danger">{banText(user.ban)}</small>
              ) : (
                user.warnings.length > 0 && (
                  <small>{plural(user.warnings.length, "warning")}</small>
                )
              )}
            </>
          ),
          cells: [
            user.email,
            <When at={user.createdAt} none="Unknown" />,
            <>
              <When at={user.lastLoginAt} none="Unknown" />
              {user.sessions > 0 && (
                <small>{plural(user.sessions, "session")}</small>
              )}
            </>,
            user.designs,
            <Button
              size="sm"
              variant="outline"
              aria-label={`Manage ${user.email}`}
              aria-haspopup="dialog"
              onClick={() => setManaged(user.id)}
            >
              Manage
            </Button>,
          ],
        })}
      />
      {user && (
        <Manage
          key={user.id}
          user={user}
          scans={panel.scans.filter(({ userId }) => userId === user.id)}
          onClose={() => {
            setManaged(null);
            if (new URLSearchParams(location.search).has("user"))
              history.replaceState(null, "", "?tab=users");
          }}
        />
      )}
    </>
  );
}

const banText = ({ until }: NonNullable<AdminUser["ban"]>) =>
  until ? `Banned until ${date.format(new Date(until))}` : "Banned for good";

const lengths = [
  { value: 1, label: "For a day" },
  { value: 7, label: "For a week" },
  { value: 30, label: "For 30 days" },
  { value: 0, label: "Until I lift it" },
] as const;

/** One message to send, which opens below its button. */
function Message({
  id,
  label,
  submit,
  initial = "",
  optional = false,
  maxLength = 500,
  pending,
  children,
  onSubmit,
}: {
  id: string;
  label: string;
  submit: string;
  initial?: string;
  optional?: boolean;
  maxLength?: number;
  pending: boolean;
  children?: ReactNode;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <form
      className="admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) onSubmit(text.trim());
      }}
    >
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={3}
        autoFocus
        maxLength={maxLength}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {children}
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={pending || (!optional && !text.trim())}
      >
        {submit}
      </Button>
    </form>
  );
}

function Manage({
  user,
  scans,
  onClose,
}: {
  user: AdminUser;
  scans: AdminScan[];
  onClose: () => void;
}) {
  const { act, pending, outcome } = useAction();
  const [open, setOpen] = useState<"warn" | "ban" | "note" | null>(null);
  const [length, setLength] = useState<(typeof lengths)[number]["value"]>(7);
  const [typed, setTyped] = useState("");
  const [expanded, setExpanded] = useState(false);
  const sessions = useQuery({
    queryKey: [...adminKey, "sessions", user.id],
    queryFn: () => api.adminSessions(user.id),
    enabled: expanded && user.sessions > 0,
    refetchInterval: 30_000,
    gcTime: 0,
    retry: false,
  });
  const close = () => setOpen(null);
  const opener = (form: NonNullable<typeof open>, label: string) => (
    <Button
      size="sm"
      variant="outline"
      aria-expanded={open === form}
      disabled={pending}
      onClick={() => setOpen(open === form ? null : form)}
    >
      {open === form ? "Cancel" : label}
    </Button>
  );
  const success = successRate(scans);
  const days = lastDays(30).map((day) => ({
    day,
    count: scans.filter(({ at }) => dayOf(at) === day).length,
  }));
  const confirmed = typed.trim().toLowerCase() === user.email.toLowerCase();
  return (
    <ManageDialog title={user.name} onClose={onClose}>
      <p>{user.email}</p>
      <Stats
        label="Use"
        items={[
          { name: "Designs", value: user.designs },
          {
            name: "Success",
            value: success === null ? "–" : percent(success),
          },
          {
            name: "Shared",
            value: scans.filter(({ shared }) => shared).length,
          },
          {
            name: "Tool calls",
            value: scans.reduce((sum, { calls }) => sum + calls, 0),
          },
        ]}
      />
      {scans.length > 0 && (
        <>
          <DayChart
            title={<h3>Scans</h3>}
            noun="scan"
            days={days}
            empty="No scans in the last 30 days"
          />
          <table className="admin-recent">
            <caption className="sr-only">Latest scans</caption>
            <tbody>
              {scans.slice(0, 5).map((scan) => (
                <tr key={scan.id}>
                  <th scope="row">{scan.site}</th>
                  <td>
                    <i data-state={stateOf(scan)} />
                    {states[stateOf(scan)]}
                  </td>
                  <td>
                    <When at={scan.at} none="" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <a href={`?tab=scans&user=${encodeURIComponent(user.id)}`}>
            View all designs
          </a>
        </>
      )}
      <ul className="mt-4">
        <li>
          {user.sessions > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded
                ? "Hide sessions"
                : `View ${plural(user.sessions, "session")}`}
            </Button>
          ) : (
            <p>No open sessions</p>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={pending || !user.sessions}
            onClick={() =>
              act(
                () => api.adminAction(user.id, "logout"),
                "Logged out everywhere.",
              )
            }
          >
            Log out everywhere
          </Button>
          {expanded && user.sessions > 0 && (
            <div className="admin-sessions">
              {sessions.isPending ? (
                <p>Loading sessions…</p>
              ) : sessions.isError ? (
                <p role="alert">
                  {explain(sessions.error)}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void sessions.refetch()}
                  >
                    Try again
                  </Button>
                </p>
              ) : sessions.data.length === 0 ? (
                <p>No open sessions</p>
              ) : (
                sessions.data.map(({ id, createdAt, expiresAt }) => (
                  <div key={id}>
                    <p>
                      Started {date.format(new Date(createdAt))}
                      <br />
                      Expires {date.format(new Date(expiresAt))}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        act(
                          () => api.adminRevokeSession(user.id, id),
                          "Session ended.",
                        )
                      }
                    >
                      End session
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}
        </li>
        <li>
          <p>
            {user.warnings.length > 0
              ? plural(user.warnings.length, "warning")
              : "Show a message on their dashboard until they confirm it"}
          </p>
          {opener("warn", "Warn")}
          {open === "warn" && (
            <Message
              id="warn-text"
              label="What should this user know or change?"
              submit="Send warning"
              pending={pending}
              onSubmit={(message) =>
                act(
                  () => api.adminWarn(user.id, message),
                  "Warning sent.",
                  close,
                )
              }
            />
          )}
          {user.warnings.length > 0 && (
            <div className="admin-sessions">
              {user.warnings.map(({ id, message, at, seen }) => (
                <div key={id}>
                  <p>
                    {message}
                    <br />
                    <small>
                      {date.format(new Date(at))} ·{" "}
                      {seen ? "Confirmed" : "Not confirmed yet"}
                    </small>
                  </p>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      act(
                        () => api.adminWithdraw(user.id, id),
                        "Warning withdrawn.",
                      )
                    }
                  >
                    Withdraw
                  </Button>
                </div>
              ))}
            </div>
          )}
        </li>
        <li>
          <p>
            {user.ban ? (
              <>
                {banText(user.ban)}
                {user.ban.reason && (
                  <>
                    <br />
                    {user.ban.reason}
                  </>
                )}
              </>
            ) : (
              "Stop logins, scans and share links"
            )}
          </p>
          {user.ban ? (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                act(() => api.adminAction(user.id, "unban"), "Ban lifted.")
              }
            >
              Unban
            </Button>
          ) : (
            opener("ban", "Ban")
          )}
          {!user.ban && open === "ban" && (
            <Message
              id="ban-reason"
              label="Reason, shown when they try to log in (optional)"
              submit="Ban user"
              optional
              pending={pending}
              onSubmit={(reason) =>
                act(
                  () => api.adminBan(user.id, { reason, days: length || null }),
                  "Banned and logged out.",
                  close,
                )
              }
            >
              <Select
                id="ban-length"
                label="How long"
                value={length}
                options={[...lengths]}
                onChange={setLength}
              />
            </Message>
          )}
        </li>
        <li>
          <p className="admin-note-text">
            {user.note || "No private note. Only you would see it"}
          </p>
          {opener("note", user.note ? "Edit note" : "Add note")}
          {open === "note" && (
            <Message
              id="note-text"
              label="Private note"
              submit="Save note"
              initial={user.note}
              optional
              maxLength={1000}
              pending={pending}
              onSubmit={(note) =>
                act(() => api.adminNote(user.id, note), "Note saved.", close)
              }
            />
          )}
        </li>
      </ul>
      <form
        className="scan-form login-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending && confirmed)
            act(() => api.adminDelete(user.id, user.email), "");
        }}
      >
        <label htmlFor="confirm-email">
          To delete this user with every design, bookmark and share link, type
          their email. This cannot be undone, and they could sign up again. To
          keep them out, ban them instead.
        </label>
        <input
          id="confirm-email"
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          className="danger"
          disabled={pending || !confirmed}
        >
          Delete user
        </Button>
      </form>
      {outcome}
    </ManageDialog>
  );
}
