"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { explain } from "../account";
import { comeBack, leaveFor, type Provider, providers } from "../login/clerk";
import { ProviderMark } from "../login/form";
import { Providers } from "../providers";
import { Button } from "../ui/button";
import { Failure } from "../ui/failure";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import "./admin.css";
import { Activity } from "./activity";
import { adminKey, api } from "./api";
import { Overview } from "./overview";
import { Scans } from "./scans";
import { Site } from "./site";
import { Users } from "./users";

const names = Object.keys(providers) as Provider[];
const tabs = {
  overview: "Overview",
  users: "Users",
  scans: "Designs",
  site: "Site",
  activity: "Activity",
};
const clock = new Intl.DateTimeFormat("en", { timeStyle: "medium" });

function Login({ clerk, mail }: { clerk: string; mail: boolean }) {
  const client = useQueryClient();
  const leave = useMutation({
    mutationFn: (provider: Provider) =>
      leaveFor(provider, clerk, location.pathname),
  });
  const back = useMutation({
    mutationFn: (link: string | null) =>
      link
        ? api.adminLogin({ link })
        : comeBack(clerk, (token) => api.adminLogin({ token })),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKey }),
    // A refresh must not repeat the exchange. Clerk reads the address before.
    onSettled: () => history.replaceState(null, "", location.pathname),
  });
  const send = useMutation({
    mutationFn: (email: string) => api.adminLink(email),
  });
  const link = new URLSearchParams(location.hash.slice(1)).get("link");
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (!names.some((name) => query.has(name))) return;
    back.mutate(null);
  }, []);
  const error = send.error ?? back.error ?? leave.error;
  if (back.isPending || back.isSuccess)
    return <p role="status">Finishing your login</p>;
  // A click, because mail scanners open links and would use them up.
  if (link)
    return (
      <div className="auth admin-login">
        <h1>Admin</h1>
        <Button className="mt-7 w-full" onClick={() => back.mutate(link)}>
          Log in
        </Button>
      </div>
    );
  return (
    <div className="auth admin-login">
      <h1>Admin</h1>
      <p className="auth-intro">Only the owner of this site can log in here.</p>
      <div className="auth-providers">
        {names.map((provider) => (
          <Button
            key={provider}
            variant="outline"
            disabled={leave.isPending}
            onClick={() => {
              back.reset();
              leave.mutate(provider);
            }}
          >
            <ProviderMark provider={provider} />
            Continue with {providers[provider]}
          </Button>
        ))}
        {mail && <p className="auth-divider">or</p>}
      </div>
      {mail && (
        <form
          className="scan-form login-form"
          onSubmit={(event) => {
            event.preventDefault();
            back.reset();
            leave.reset();
            send.mutate(String(new FormData(event.currentTarget).get("email")));
          }}
        >
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
          <Button type="submit" disabled={send.isPending || leave.isPending}>
            {send.isPending ? "Sending link…" : "Email me a login link"}
          </Button>
          <p role="status">
            {send.isSuccess &&
              "If this is the owner’s address, a link is on the way. It works once, for an hour."}
          </p>
        </form>
      )}
      <p role="alert" className="mt-4 text-danger">
        {error && explain(error)}
      </p>
    </div>
  );
}

function Panel() {
  const client = useQueryClient();
  const state = useQuery({
    queryKey: adminKey,
    queryFn: () => api.admin(),
    refetchInterval: 30_000,
  });
  const logout = useMutation({
    mutationFn: () => api.adminLogout(),
    onSuccess: () => client.resetQueries({ queryKey: adminKey }),
  });
  const panel = state.data?.panel;
  const asked = new URLSearchParams(location.search).get("tab");
  const tab =
    asked && Object.hasOwn(tabs, asked)
      ? (asked as keyof typeof tabs)
      : "overview";
  return (
    <>
      <header>
        <div className="wrap masthead admin-header">
          <Wordmark href={location.pathname} />
          <div className="row">
            <ThemeToggle />
            {panel && (
              <Button
                variant="outline"
                size="sm"
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                {logout.isError ? "Try logging out again" : "Log out"}
              </Button>
            )}
          </div>
        </div>
      </header>
      <main className="wrap scan admin">
        {state.isPending ? (
          <p role="status">Checking your session</p>
        ) : !state.data ? (
          <Failure
            title="The admin panel did not load"
            text={explain(state.error)}
          >
            <Button onClick={() => void state.refetch()}>Try again</Button>
          </Failure>
        ) : panel ? (
          <>
            <nav className="admin-tabs" aria-label="Admin">
              {Object.entries(tabs).map(([id, name]) => (
                <a
                  key={id}
                  href={`?tab=${id}`}
                  aria-current={id === tab ? "page" : undefined}
                >
                  {name}
                </a>
              ))}
            </nav>
            <div className="admin-title">
              <h1>{tabs[tab]}</h1>
              <div>
                <span>Updated {clock.format(state.dataUpdatedAt)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  aria-busy={state.isFetching}
                  disabled={state.isFetching}
                  onClick={() =>
                    void client.invalidateQueries({ queryKey: adminKey })
                  }
                >
                  <RefreshCw aria-hidden /> Refresh
                </Button>
              </div>
            </div>
            {state.isError && (
              <p role="alert" className="admin-warnings">
                Refresh failed. Showing the last available data.{" "}
                {explain(state.error)}
              </p>
            )}
            {tab === "users" ? (
              <Users panel={panel} />
            ) : tab === "scans" ? (
              <Scans panel={panel} />
            ) : tab === "site" ? (
              <Site panel={panel} />
            ) : tab === "activity" ? (
              <Activity panel={panel} />
            ) : (
              <Overview panel={panel} />
            )}
          </>
        ) : (
          <Login clerk={state.data.clerk} mail={state.data.mail} />
        )}
      </main>
    </>
  );
}

export default function AdminPage() {
  return (
    <Providers>
      <Panel />
    </Providers>
  );
}
