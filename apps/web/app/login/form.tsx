"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type FormEvent } from "react";
import { api } from "../../lib/api";
import { explain, sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

interface Credentials {
  name: string;
  email: string;
  password: string;
}

export function AccountForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const client = useQueryClient();
  const session = useSession();
  const loggedIn = Boolean(session.data?.email);
  const creating = mode === "signup";
  const submit = useMutation({
    mutationFn: ({ name, email, password }: Credentials) =>
      creating
        ? api.register(name, email, password)
        : api.login(email, password),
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
      name: String(data.get("name") ?? ""),
      email: String(data.get("email")),
      password: String(data.get("password")),
    });
  }

  const error = submit.error ?? session.error;
  const devLogin = session.data?.devLogin;
  return (
    <div className="auth">
      <h1>{creating ? "Create your account" : "Log in"}</h1>
      <form onSubmit={onSubmit} className="scan-form login-form">
        {creating && (
          <>
            <label htmlFor="name">Name</label>
            <input
              id="name"
              name="name"
              autoComplete="name"
              maxLength={80}
              required
            />
          </>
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
      <p className="auth-switch">
        {creating ? "Already have an account? " : "New to Stylenome? "}
        <Link href={creating ? "/login" : "/signup"}>
          {creating ? "Log in" : "Create an account"}
        </Link>
      </p>
      {devLogin && !creating && (
        <div className="dev-login">
          <p>
            Development test login: <code>{devLogin.email}</code>{" "}
            <code>{devLogin.password}</code>
          </p>
          <Button
            variant="outline"
            size="sm"
            aria-disabled={submit.isPending}
            onClick={() => submit.mutate({ name: "", ...devLogin })}
          >
            Use test account
          </Button>
        </div>
      )}
    </div>
  );
}
