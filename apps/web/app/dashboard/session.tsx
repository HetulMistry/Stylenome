"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "../../lib/api";
import { sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

/** Sends visitors without a session to the login page. */
export function useRequiredSession() {
  const router = useRouter();
  const session = useSession();
  const loggedOut = session.isSuccess && !session.data.email;
  useEffect(() => {
    if (loggedOut) router.replace("/login");
  }, [loggedOut, router]);
  return session;
}

export function AccountBar() {
  const client = useQueryClient();
  const session = useSession();
  const logout = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      client.removeQueries({ queryKey: ["library"] });
      return client.invalidateQueries({ queryKey: sessionKey });
    },
  });
  return (
    <div className="account-bar">
      <span>{session.data?.name}</span>
      <Button
        variant="outline"
        size="sm"
        aria-disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        {logout.isError ? "Try logging out again" : "Log out"}
      </Button>
    </div>
  );
}
