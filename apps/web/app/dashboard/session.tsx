"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { LogOut } from "lucide-react";
import { api } from "../../lib/api";
import { sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

/** Sends visitors without a session to the login page. */
export function useRequiredSession() {
  const session = useSession();
  const loggedOut = session.isSuccess && !session.data.email;
  useEffect(() => {
    if (loggedOut) window.location.replace("/login");
  }, [loggedOut]);
  return session;
}

export function AccountBar({ sidebar = false }: { sidebar?: boolean }) {
  const client = useQueryClient();
  const session = useSession();
  const logout = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      client.removeQueries({ queryKey: ["library"] });
      return client.invalidateQueries({ queryKey: sessionKey });
    },
  });
  const name = session.data?.name?.trim() || session.data?.email || undefined;
  const label = logout.isError ? "Try logging out again" : "Log out";
  return (
    <div className="account-bar">
      {sidebar && name && (
        <span className="account-initial" aria-hidden>
          {Array.from(name)[0]?.toUpperCase()}
        </span>
      )}
      <span className="account-name" title={name}>
        {name}
      </span>
      <Button
        variant="outline"
        size="sm"
        aria-disabled={logout.isPending}
        aria-label={label}
        title={label}
        onClick={() => logout.mutate()}
      >
        {sidebar ? <LogOut aria-hidden /> : label}
      </Button>
    </div>
  );
}
