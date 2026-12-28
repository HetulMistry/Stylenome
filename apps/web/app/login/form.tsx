"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Shuffle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { repo } from "../../lib/site";
import { explain, sessionKey, useSession } from "../account";
import { Button } from "../ui/button";

interface Fields {
  name: string;
  email: string;
  password: string;
  token: string;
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

export type AccountMode = "login" | "signup" | "forgot" | "password";

const copy = {
  login: {
    title: "Log in",
    intro: "Pick up where you left off in your design library.",
    action: "Log in",
    busy: "Logging in…",
  },
  signup: {
    title: "Create your account",
    intro: "Start with a scan and build your design library.",
    action: "Create account",
    busy: "Creating account…",
  },
  forgot: {
    title: "Reset your password",
    intro: "We will email you a link to choose a new one.",
    action: "Send link",
    busy: "Sending link…",
  },
  password: {
    title: "Choose a password",
    intro: "Saving it logs you out everywhere else.",
    action: "Save password",
    busy: "Saving password…",
  },
};

const focus = (element: HTMLElement | null) => element?.focus();

export function AccountForm({ mode }: { mode: AccountMode }) {
  const client = useQueryClient();
  const session = useSession();
  const { email: user, mail, full } = session.data ?? {};
  const { title, intro, action, busy } = copy[mode];
  const creating = mode === "signup";
  const [visible, setVisible] = useState(false);
  const submit = useMutation({
    mutationFn: async ({ name, email, password, token }: Fields) => {
      if (mode === "login") await api.login(email, password);
      else if (mode === "forgot") await api.forgotPassword(email);
      else if (mode === "password")
        await api.setPassword(email, token, password);
      else await api.register(name, email, mail ? undefined : password);
    },
    onSuccess: () => {
      if (mode === "password") window.location.replace("/app");
    },
    onSettled: () => client.invalidateQueries({ queryKey: sessionKey }),
  });

  const elsewhere =
    mode === "password"
      ? session.data && !mail && "/login"
      : user && mode !== "forgot"
        ? "/app"
        : creating && full && "/login";
  useEffect(() => {
    if (elsewhere) window.location.replace(elsewhere);
  }, [elsewhere]);

  if (session.isPending || elsewhere)
    return <p role="status">Checking your session</p>;

  if (mode === "forgot" && session.data && !mail)
    return (
      <div className="auth-layout">
        <div className="auth">
          <h1>{title}</h1>
          <p className="auth-intro">
            This server does not send email, so it cannot reset a password.
            Whoever runs it can{" "}
            <a href={`${repo}/blob/main/docs/email.md`}>turn email on</a>.
          </p>
          <p className="auth-intro">
            <a href="/login">Back to login</a>
          </p>
        </div>
        <TypeProof />
      </div>
    );

  // The server never gets past the lines above, so the link is readable here.
  const link = new URLSearchParams(location.hash.slice(1));
  const incomplete = mode === "password" && !link.get("token");
  const sent = submit.isSuccess && (mode === "forgot" || (creating && mail));
  if (incomplete || sent)
    return (
      <div className="auth-layout">
        <div className="auth">
          {sent ? (
            // The form and its focus are gone, so say what replaced them.
            <h1 ref={focus} tabIndex={-1}>
              Check your inbox
            </h1>
          ) : (
            <h1>This link is incomplete</h1>
          )}
          <p className="auth-intro">
            {!sent
              ? "Open the link in your email again, or request a new one."
              : creating
                ? `We sent a link to ${submit.variables.email}. Open it within an hour to choose your password.`
                : `If ${submit.variables.email} has an account, a link to choose a new password is on its way. It works for an hour.`}
          </p>
          <p className="auth-intro">
            {sent && "Nothing there? Look in your spam folder, or "}
            <a href={creating ? "/signup" : "/forgot"}>
              {sent ? "send another link" : "Request a new link"}
            </a>
          </p>
        </div>
        <TypeProof />
      </div>
    );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submit.isPending) return;
    const data = new FormData(event.currentTarget);
    submit.mutate({
      name: String(data.get("name") ?? ""),
      email: String(data.get("email")),
      password: String(data.get("password") ?? ""),
      token: link.get("token") ?? "",
    });
  }

  const error = submit.error ?? session.error;
  // With email on, sign-up asks for the password once the address is proven.
  const choosing = mode === "password" || (creating && !mail);
  return (
    <div className="auth-layout">
      <div className="auth">
        <h1>{title}</h1>
        <p className="auth-intro">
          {creating && mail
            ? "We will email you a link to choose a password."
            : intro}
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
            defaultValue={
              (mode === "password" ? link.get("email") : user) ?? ""
            }
            readOnly={mode === "password"}
            required
          />
          {(mode === "login" || choosing) && (
            <>
              <label htmlFor="password">Password</label>
              <div className="password-field">
                <input
                  id="password"
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete={choosing ? "new-password" : "current-password"}
                  aria-describedby={choosing ? "password-hint" : undefined}
                  minLength={choosing ? 12 : 8}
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
              {choosing ? (
                <p id="password-hint">At least 12 characters</p>
              ) : (
                <a href="/forgot" className="forgot-link">
                  Forgot password?
                </a>
              )}
            </>
          )}
          {creating && (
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
          )}
          <Button
            type="submit"
            disabled={submit.isPending}
            aria-busy={submit.isPending}
          >
            {submit.isPending ? busy : action}
          </Button>
          <p role="alert" data-failed={Boolean(error)}>
            {error && explain(error)}
          </p>
        </form>
        {mode === "password" ? (
          <p className="auth-switch">
            Link not working? <a href="/forgot">Reset your password</a>
            {!full && (
              <>
                {" or "}
                <a href="/signup">sign up</a>
              </>
            )}
            {" again"}
          </p>
        ) : mode === "login" ? (
          !full && (
            <p className="auth-switch">
              New to Stylenome? <a href="/signup">Create an account</a>
            </p>
          )
        ) : (
          <p className="auth-switch">
            {creating ? "Already have an account? " : "Remembered it? "}
            <a href="/login">Log in</a>
          </p>
        )}
      </div>
      <TypeProof />
    </div>
  );
}
