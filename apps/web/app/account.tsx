"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiRequestError } from "@stylenome/api-client";
import { useEffect } from "react";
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

/** Sends visitors who are not logged in to the login page. */
export function useRequiredSession() {
  const session = useSession();
  const loggedOut = session.isSuccess && !session.data.email;
  useEffect(() => {
    if (loggedOut) window.location.replace("/login");
  }, [loggedOut]);
  return session;
}

export function explain(error: Error) {
  if (error instanceof ApiRequestError) {
    // The request limit has no message of its own, unlike a locked login.
    if (error.status === 429 && error.response.code === "INVALID_REQUEST")
      return "Too many attempts. Wait a minute and try again.";
    return error.message;
  }
  if (error instanceof TypeError)
    return location.hostname === "127.0.0.1"
      ? "The Stylenome service is not running. Start it with bun run dev:local."
      : "Stylenome cannot be reached. Check your connection and try again.";
  return "Something in the request failed. Try again.";
}

export function AccountButton() {
  const session = useSession();
  const loggedIn = Boolean(session.data?.email);
  return (
    <a
      href={loggedIn ? "/app" : "/login"}
      className={buttonVariants({ size: "sm", className: "account" })}
    >
      {loggedIn ? "Dashboard" : "Log in"}
    </a>
  );
}
