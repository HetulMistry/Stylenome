"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ScanStatus } from "@stylenome/api-client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "../../lib/api";
import { explain, sessionKey, useSession } from "../account";
import { Button, buttonVariants } from "../ui/button";

const finished = (status: ScanStatus) =>
  status === "completed" || status === "failed";
const label = (status: ScanStatus) =>
  status === "completed"
    ? "Ready"
    : status === "failed"
      ? "Failed"
      : "Scanning";
const time = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function LogoutButton() {
  const client = useQueryClient();
  const logout = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      client.removeQueries({ queryKey: ["scans"] });
      return client.invalidateQueries({ queryKey: sessionKey });
    },
  });
  return (
    <Button
      variant="outline"
      size="sm"
      aria-disabled={logout.isPending}
      onClick={() => logout.mutate()}
    >
      {logout.isError ? "Try logging out again" : "Log out"}
    </Button>
  );
}

export function ScanList() {
  const router = useRouter();
  const session = useSession();
  const email = session.data?.email;
  const loggedOut = session.isSuccess && !email;
  const scans = useQuery({
    queryKey: ["scans"],
    queryFn: () => api.recentScans(),
    enabled: Boolean(email),
    refetchInterval: ({ state }) =>
      state.data?.some(({ status }) => !finished(status)) ? 2000 : false,
  });

  useEffect(() => {
    if (loggedOut) router.replace("/login");
  }, [loggedOut, router]);

  const error = session.error ?? scans.error;
  if (error) return <p role="alert">{explain(error)}</p>;
  if (!email || !scans.data) return <p role="status">Loading your scans</p>;

  return (
    <>
      <div className="dashboard-title">
        <div>
          <h1>Dashboard</h1>
          <p>Logged in as {email}</p>
        </div>
        <Link href="/scan" className={buttonVariants()}>
          New scan
        </Link>
      </div>
      {scans.data.length === 0 ? (
        <p>
          No scans since Stylenome last started. Scan a page to see it here.
        </p>
      ) : (
        <ul className="scan-list">
          {scans.data.map(({ id, url, status, failure, createdAt }) => (
            <li key={id}>
              <Link href={`/scan?id=${id}`}>
                <span>
                  {url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </span>
                <small>{failure ?? label(status)}</small>
                <time dateTime={createdAt}>
                  {time.format(new Date(createdAt))}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
