"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "@stylenome/api-client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, LogOut, ShieldCheck, X } from "lucide-react";
import { api } from "../../lib/api";
import { explain, useSession } from "../account";
import { Button, buttonVariants } from "../ui/button";

export function AccountBar({ sidebar = false }: { sidebar?: boolean }) {
  const client = useQueryClient();
  const session = useSession();
  const [managing, setManaging] = useState(false);
  function signedOut() {
    client.clear();
    window.location.replace("/login");
  }
  const logout = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: signedOut,
  });
  const name = session.data?.name?.trim() || session.data?.email || undefined;
  const label = logout.isError ? "Try logging out again" : "Log out";
  return (
    <div className="account-bar">
      {sidebar && name && (
        <span className="account-initial" title={name} aria-hidden>
          {Array.from(name)[0]?.toUpperCase()}
        </span>
      )}
      <span className="account-name" title={name}>
        {name}
      </span>
      <Button
        variant="outline"
        size="sm"
        className="session-trigger"
        aria-label="Active sessions"
        title="Active sessions"
        aria-haspopup="dialog"
        disabled={logout.isPending}
        onClick={() => setManaging(true)}
      >
        <ShieldCheck aria-hidden />
      </Button>
      {managing &&
        createPortal(
          <SessionDialog
            onClose={() => setManaging(false)}
            onLogout={signedOut}
          />,
          document.body,
        )}
      <Button
        variant="outline"
        size="sm"
        disabled={logout.isPending}
        aria-label={label}
        title={label}
        onClick={() => logout.mutate()}
      >
        {sidebar ? <LogOut aria-hidden /> : label}
      </Button>
    </div>
  );
}

const timestamp = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});

function SessionDialog({
  onClose,
  onLogout,
}: {
  onClose: () => void;
  onLogout: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState<string>();
  const [notice, setNotice] = useState("");
  const { email, mail, full } = useSession().data ?? {};
  const sessions = useQuery({
    queryKey: ["active-sessions"],
    queryFn: () => api.sessions(),
    retry: false,
    gcTime: 0,
  });
  const end = useMutation({
    mutationFn: (id: string) =>
      id === "all" ? api.logoutAll() : api.revokeSession(id),
    onSuccess: async (_, id) => {
      if (id === "all") return onLogout();
      setConfirm(undefined);
      close.current?.focus();
      setNotice("Session ended.");
      await sessions.refetch();
    },
    onError: async (error) => {
      setNotice("");
      if (error instanceof ApiRequestError && error.status === 404) {
        await sessions.refetch();
      }
    },
  });
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const target = sessions.data?.find((s) => s.id === confirm && !s.current);
  function choose(id?: string) {
    setConfirm(id);
    setNotice("");
    end.reset();
    close.current?.focus();
  }
  return (
    <dialog
      className="scan-dialog session-dialog"
      ref={dialog}
      aria-labelledby="sessions-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
      onClose={onClose}
    >
      <div className="dashboard-heading">
        <h2 id="sessions-title">
          {confirm === "delete" ? "Delete account" : "Active sessions"}
        </h2>
        <Button
          ref={close}
          size="sm"
          variant="outline"
          aria-label="Close sessions"
          onClick={() => dialog.current?.close()}
        >
          <X aria-hidden />
        </Button>
      </div>
      {sessions.isPending ? (
        <p role="status">Loading sessions…</p>
      ) : sessions.isError ? (
        <div role="alert">
          <p>{explain(sessions.error)}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void sessions.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : !sessions.data.length ? (
        <p>
          No active sessions. <a href="/login">Log in again</a>
        </p>
      ) : confirm === "delete" && email ? (
        <DeleteAccount
          email={email}
          mail={mail}
          full={full}
          onCancel={() => choose()}
        />
      ) : confirm ? (
        <>
          <p>
            {confirm === "all"
              ? "This will log you out on every device, including this one. Shared links will still work."
              : target
                ? "End the session started " +
                  timestamp.format(new Date(target.createdAt)) +
                  "?"
                : "This session has already ended."}
          </p>
          <div className="row">
            {(confirm === "all" || target) && (
              <Button
                size="sm"
                disabled={end.isPending}
                onClick={() => end.mutate(confirm)}
              >
                {confirm === "all" ? "Confirm logout" : "Confirm end session"}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={end.isPending}
              onClick={() => choose()}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <ul>
            {sessions.data.map((s) => (
              <li key={s.id}>
                <div>
                  <strong>
                    {s.current ? "This session" : "Other session"}
                  </strong>
                  <p>
                    Signed in{" "}
                    <time dateTime={s.createdAt}>
                      {timestamp.format(new Date(s.createdAt))}
                    </time>
                  </p>
                  <p>
                    Expires{" "}
                    <time dateTime={s.expiresAt}>
                      {timestamp.format(new Date(s.expiresAt))}
                    </time>
                  </p>
                </div>
                {!s.current && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={end.isPending}
                    aria-label={
                      "End session started " +
                      timestamp.format(new Date(s.createdAt))
                    }
                    onClick={() => choose(s.id)}
                  >
                    End session
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <p role="status">{notice}</p>
          <div className="row">
            <Button
              size="sm"
              disabled={end.isPending}
              onClick={() => choose("all")}
            >
              Log out everywhere
            </Button>
            {mail && (
              <a
                href="/forgot"
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                Change password
              </a>
            )}
          </div>
          <button
            type="button"
            className="delete-account"
            disabled={end.isPending}
            onClick={() => choose("delete")}
          >
            Delete account
          </button>
        </>
      )}
      {end.isError && <p role="alert">{explain(end.error)}</p>}
    </dialog>
  );
}

/** Asks for proof again, because an open tab is not enough to delete it all. */
function DeleteAccount({
  email,
  mail,
  full,
  onCancel,
}: {
  email: string;
  mail: boolean | undefined;
  full: boolean | undefined;
  onCancel: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const send = useMutation({ mutationFn: () => api.emailLogin(email) });
  const remove = useMutation({
    mutationFn: (proof: string) =>
      api.deleteAccount(
        mail ? { code: proof.replace(/\s/g, "") } : { password: proof },
      ),
    onSuccess: () => window.location.replace("/"),
  });
  const error = send.error ?? remove.error;
  const asking = mail && !send.isSuccess;
  const proofInput = (
    <input
      id="proof"
      name="proof"
      type={mail || visible ? "text" : "password"}
      inputMode={mail ? "numeric" : undefined}
      autoComplete={mail ? "one-time-code" : "current-password"}
      autoFocus
      required
    />
  );
  return (
    <form
      className="scan-form login-form"
      onSubmit={(event) => {
        event.preventDefault();
        const proof = new FormData(event.currentTarget).get("proof");
        if (asking) send.mutate();
        else remove.mutate(String(proof));
      }}
    >
      <p>
        This deletes your account with every saved design, bookmark and share
        link. It cannot be undone.
        {full &&
          " This server then has no account until you sign up on its private address."}
      </p>
      {!asking && (
        <>
          <label htmlFor="proof">
            {mail ? `Code we sent to ${email}` : "Your password"}
          </label>
          {mail ? (
            proofInput
          ) : (
            <div className="password-field">
              {proofInput}
              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible((shown) => !shown)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
          )}
        </>
      )}
      <div className="row">
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="danger"
          disabled={send.isPending || remove.isPending}
        >
          {asking ? "Email me a code to confirm" : "Delete my account"}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p role="alert" data-failed={Boolean(error)}>
        {error && explain(error)}
      </p>
    </form>
  );
}
