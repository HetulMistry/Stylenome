import type { AdminPanel } from "@stylenome/api-client";
import { useState } from "react";
import { date } from "../dashboard/shared";
import { Button } from "../ui/button";
import { api } from "./api";
import { useAction } from "./dialog";

export function Site({ panel: { site, sessions } }: { panel: AdminPanel }) {
  const { act, pending, outcome } = useAction();
  const [announcement, setAnnouncement] = useState(site.announcement);
  const [address, setAddress] = useState("");
  const switches = [
    {
      key: "signUpsPaused",
      name: "Sign-ups",
      text: "Pausing refuses new accounts. Everyone who has one can still log in.",
    },
    {
      key: "scansPaused",
      name: "Scans",
      text: "Pausing refuses new and repeated scans. Scans that already started finish.",
    },
  ] as const;
  return (
    <div className="admin-site">
      {switches.map(({ key, name, text }) => (
        <section className="panel" key={key}>
          <h2>{name}</h2>
          <p>{text}</p>
          <div>
            <strong>{site[key] ? "Paused" : "Open"}</strong>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                act(
                  () => api.adminSite({ [key]: !site[key] }),
                  site[key] ? `${name} are open again.` : `${name} are paused.`,
                )
              }
            >
              {site[key] ? "Resume" : "Pause"} {name.toLowerCase()}
            </Button>
          </div>
        </section>
      ))}
      <section className="panel">
        <h2>Announcement</h2>
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            act(
              () => api.adminSite({ announcement }),
              announcement.trim()
                ? "Announcement published."
                : "Announcement removed.",
            );
          }}
        >
          <label htmlFor="announcement">
            Shown on the dashboard of every user until you clear it
          </label>
          <textarea
            id="announcement"
            rows={3}
            maxLength={300}
            value={announcement}
            onChange={(event) => setAnnouncement(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={pending || announcement.trim() === site.announcement}
          >
            {site.announcement && !announcement.trim() ? "Remove" : "Publish"}
          </Button>
        </form>
      </section>
      <section className="panel">
        <h2>Blocked websites</h2>
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            act(
              () =>
                api.adminSite({
                  blockedSites: [...new Set([...site.blockedSites, address])],
                }),
              "Website blocked.",
              () => setAddress(""),
            );
          }}
        >
          <label htmlFor="blocked-site">
            Nobody can scan these or their subdomains. Finished designs stay
            until you delete them
          </label>
          <input
            id="blocked-site"
            placeholder="example.com"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={2048}
            required
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={pending || !address.trim()}
          >
            Block website
          </Button>
        </form>
        <ul>
          {site.blockedSites.map((host) => (
            <li key={host}>
              {host}
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Unblock ${host}`}
                disabled={pending}
                onClick={() =>
                  act(
                    () =>
                      api.adminSite({
                        blockedSites: site.blockedSites.filter(
                          (other) => other !== host,
                        ),
                      }),
                    "Website unblocked.",
                  )
                }
              >
                Unblock
              </Button>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <h2>Admin sessions</h2>
        <p>Every open login to this panel. Each ends after eight hours.</p>
        <ul>
          {sessions.map(({ id, email, current, createdAt, expiresAt }) => (
            <li key={id}>
              <p>
                {email}
                <br />
                <small>
                  Started {date.format(new Date(createdAt))} · Expires{" "}
                  {date.format(new Date(expiresAt))}
                </small>
              </p>
              {current ? (
                <strong>This session</strong>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`End session of ${email}`}
                  disabled={pending}
                  onClick={() =>
                    act(() => api.adminEndSession(id), "Admin session ended.")
                  }
                >
                  End session
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div>
          <Button
            size="sm"
            variant="outline"
            disabled={pending || sessions.length < 2}
            onClick={() =>
              act(
                () => api.adminEndOthers(),
                "Every other admin session ended.",
              )
            }
          >
            End all other sessions
          </Button>
        </div>
      </section>
      {outcome}
    </div>
  );
}
