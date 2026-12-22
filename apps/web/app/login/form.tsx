"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { explain, sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

interface Credentials {
  name: string;
  email: string;
  password: string;
}

export function AccountForm({ mode }: { mode: "login" | "signup" }) {
  const client = useQueryClient();
  const session = useSession();
  const loggedIn = Boolean(session.data?.email);
  const creating = mode === "signup";
  const [visible, setVisible] = useState(false);
  const submit = useMutation({
    mutationFn: ({ name, email, password }: Credentials) =>
      creating
        ? api.register(name, email, password)
        : api.login(email, password),
    onSettled: () => client.invalidateQueries({ queryKey: sessionKey }),
  });

  useEffect(() => {
    if (loggedIn) window.location.replace("/dashboard");
  }, [loggedIn]);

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
        <div className="password-field">
          <input
            id="password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete={creating ? "new-password" : "current-password"}
            aria-describedby={creating ? "password-hint" : undefined}
            minLength={8}
            maxLength={200}
            required
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        {creating && <p id="password-hint">At least 8 characters</p>}
        <Button
          type="submit"
          disabled={submit.isPending}
          aria-busy={submit.isPending}
        >
          {submit.isPending
            ? creating
              ? "Creating account…"
              : "Logging in…"
            : creating
              ? "Create account"
              : "Log in"}
        </Button>
        <p role="alert" data-failed={Boolean(error)}>
          {error && explain(error)}
        </p>
      </form>
      <p className="auth-switch">
        {creating ? "Already have an account? " : "New to Stylenome? "}
        <a href={creating ? "/login" : "/signup"}>
          {creating ? "Log in" : "Create an account"}
        </a>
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
            disabled={submit.isPending}
            onClick={() => submit.mutate({ name: "", ...devLogin })}
          >
            Use test account
          </Button>
        </div>
      )}
    </div>
  );
}
