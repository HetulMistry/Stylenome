"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Shuffle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { explain, sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

interface Credentials {
  name: string;
  email: string;
  password: string;
}

const proofs = [
  [
    "Ultramarine",
    "Aa",
    "inherit",
    ["#172664", "#3055ed", "#8eabff", "#dbe4ff", "#ff6946"],
  ],
  [
    "Persimmon",
    "Gg",
    "Georgia, serif",
    ["#491918", "#c43e21", "#ff9865", "#ffdfbe", "#cded84"],
  ],
  [
    "Evergreen",
    "Rr",
    "monospace",
    ["#003934", "#00786b", "#70d3ad", "#dff9cb", "#fcafde"],
  ],
  [
    "Out of ink",
    ":)",
    "monospace",
    ["#191919", "#484848", "#969696", "#eeeeee", "#ffffff"],
  ],
] as const;

function TypeProof() {
  const [index, setIndex] = useState(0);
  const [name, glyph, font, inks] = proofs[index]!;
  return (
    <button
      type="button"
      className="type-proof"
      aria-label={"Shuffle type and color sample, currently " + name}
      onClick={() => setIndex((index + 1) % proofs.length)}
    >
      <span
        className="proof-print"
        style={{ backgroundColor: inks[1], color: inks[3] }}
      >
        <span className="proof-meta">
          <span>
            {name} · {font === "inherit" ? "Geist" : font.split(",")[0]}
          </span>
          <span>{inks[1].toUpperCase()}</span>
        </span>
        <span key={glyph} className="proof-glyph" style={{ fontFamily: font }}>
          {glyph}
        </span>
        <span className="proof-inks">
          {inks.map((ink, i) => (
            <span
              key={ink}
              style={{ backgroundColor: ink, animationDelay: i * 35 + "ms" }}
            />
          ))}
        </span>
      </span>
      <span className="proof-caption">
        <Shuffle aria-hidden /> Shuffle type &amp; color
      </span>
    </button>
  );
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
    if (loggedIn)
      window.location.replace(session.data?.onboarding ? "/welcome" : "/app");
  }, [loggedIn]);

  // A form that logged someone in stays, still busy, until the next page.
  const waiting = submit.isPending || submit.isSuccess;
  if (session.isPending || (loggedIn && !submit.isSuccess))
    return <p role="status">Checking your session</p>;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waiting) return;
    const data = new FormData(event.currentTarget);
    submit.mutate({
      name: String(data.get("name") ?? ""),
      email: String(data.get("email")),
      password: String(data.get("password")),
    });
  }

  const error = submit.error ?? session.error;
  return (
    <div className="auth-layout">
      <div className="auth">
        <h1>{creating ? "Create your account" : "Log in"}</h1>
        <p className="auth-intro">
          {creating
            ? "Start with a scan and build your design library."
            : "Pick up where you left off in your design library."}
        </p>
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
          {creating && (
            <>
              <p id="password-hint">At least 8 characters</p>
              <div className="policy-acceptance">
                <input
                  id="accept-policies"
                  type="checkbox"
                  aria-labelledby="policy-label"
                  required
                />
                <span id="policy-label">
                  <label htmlFor="accept-policies">I accept the</label>{" "}
                  <a href="/terms/" target="_blank" rel="noopener">
                    Terms and conditions
                  </a>{" "}
                  and{" "}
                  <a href="/privacy/" target="_blank" rel="noopener">
                    Privacy policy
                  </a>
                </span>
              </div>
            </>
          )}
          <Button type="submit" disabled={waiting} aria-busy={waiting}>
            {waiting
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
      </div>
      <TypeProof />
    </div>
  );
}
