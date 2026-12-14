"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, type FormEvent } from "react";
import { api } from "../../lib/api";
import { explain, sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

export function LoginForm() {
  const router = useRouter();
  const client = useQueryClient();
  const session = useSession();
  const loggedIn = Boolean(session.data?.email);
  const creating = session.data?.registered === false;
  const submit = useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      creating ? api.register(email, password) : api.login(email, password),
    onSettled: () => client.invalidateQueries({ queryKey: sessionKey }),
  });

  useEffect(() => {
    if (loggedIn) router.replace("/dashboard");
  }, [loggedIn, router]);

  if (session.isPending || loggedIn)
    return <p role="status">Checking your session</p>;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submit.isPending) return;
    const data = new FormData(event.currentTarget);
    submit.mutate({
      email: String(data.get("email")),
      password: String(data.get("password")),
    });
  }

  const error = submit.error ?? session.error;
  return (
    <>
      <h1>{creating ? "Create your account" : "Log in"}</h1>
      <form onSubmit={onSubmit} className="scan-form login-form">
        {creating && (
          <p>
            This installation has no account yet. The account is stored on this
            computer only.
          </p>
        )}
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
        />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
          aria-describedby={creating ? "password-hint" : undefined}
          minLength={8}
          maxLength={200}
          required
        />
        {creating && <p id="password-hint">At least 8 characters</p>}
        <Button type="submit" aria-disabled={submit.isPending}>
          {creating ? "Create account" : "Log in"}
        </Button>
        <p role="alert" data-failed={Boolean(error)}>
          {error && explain(error)}
        </p>
      </form>
    </>
  );
}
