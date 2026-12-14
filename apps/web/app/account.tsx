"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiRequestError } from "@stylenome/api-client";
import Link from "next/link";
import { api } from "../lib/api";
import { buttonVariants } from "./ui/button";

export const sessionKey = ["session"];

export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: () => api.session(),
    retry: false,
  });
}

export function explain(error: Error) {
  if (error instanceof ApiRequestError) {
    if (error.status === 429)
      return "Too many attempts. Wait a minute and try again.";
    return error.message;
  }
  if (error instanceof TypeError)
    return "The Stylenome service is not running. Start it with pnpm dev:local.";
  return "Something in the request failed. Try again.";
}

/** Links to the dashboard with an open session and to the login page without one. */
export function AccountButton() {
  const session = useSession();
  const loggedIn = Boolean(session.data?.email);
  return (
    <Link
      href={loggedIn ? "/dashboard" : "/login"}
      className={buttonVariants({ size: "sm", className: "account" })}
      // Hidden, with its space kept, until the session is known.
      data-pending={session.isPending}
    >
      {loggedIn ? "Dashboard" : "Log in"}
    </Link>
  );
}
