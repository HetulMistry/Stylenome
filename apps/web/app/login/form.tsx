"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "@stylenome/api-client";
import { Eye, EyeOff, Shuffle } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { regexes } from "zod/mini";
import { api } from "../../lib/api";
import { repo } from "../../lib/site";
import { explain, sessionKey, useSession } from "../account";
import { Button, buttonVariants } from "../ui/button";
import { comeBack, leaveFor, providers, type Provider } from "./clerk";

type Way = "link" | "password" | Provider;
interface Fields {
  name?: string;
  email: string;
  password?: string;
}

/** The way this browser logged in last. Storage can be blocked. */
function lastWay() {
  try {
    return localStorage.getItem("stylenome.login");
  } catch {
    return null;
  }
}
function remember(way: Way) {
  try {
    localStorage.setItem("stylenome.login", way);
  } catch {
    // Only a label depends on it.
  }
}
const LastUsed = ({ way }: { way: Way }) =>
  lastWay() === way && <span className="last-used">Last used</span>;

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

export function ProviderMark({ provider }: { provider: Provider }) {
  return provider === "google" ? (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        fill="#4285f4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"
      />
      <path
        fill="#34a853"
        d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#fbbc05"
        d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8z"
      />
      <path
        fill="#ea4335"
        d="M12 4.8c1.8 0 3.3.6 4.6 1.8L20 3.2A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 16 16"
      width="18"
      height="18"
      fill="currentColor"
      aria-hidden
    >
      <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.18-.89-1.18-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0z" />
    </svg>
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
const policies = (
  <>
    <a href="/terms/" target="_blank" rel="noopener">
      Terms and conditions
    </a>{" "}
    and{" "}
    <a href="/privacy/" target="_blank" rel="noopener">
      Privacy policy
    </a>
  </>
);

const loginStorage = (
  <p className="storage-note">
    A cookie keeps you signed in for up to 7 days. This browser also remembers
    how you logged in.
  </p>
);

/** What an emailed link carries. Only the browser gets to see it. */
const inLink = () => new URLSearchParams(location.hash.slice(1));
const signupPath = (email?: string) =>
  email ? `/signup#${new URLSearchParams({ email })}` : "/signup";
const focus = (element: HTMLElement | null) => element?.focus();

function Screen({
  title,
  intro,
  announce,
  children,
}: {
  title: string;
  intro: string;
  /** This screen took the place of a form, and its focus with it. */
  announce?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="auth-layout">
      <div className="auth wrap-anywhere">
        <h1 {...(announce ? { ref: focus, tabIndex: -1 } : {})}>{title}</h1>
        <p className="auth-intro">{intro}</p>
        {children}
      </div>
      <TypeProof />
    </div>
  );
}

function Submit({
  pending,
  disabled,
  busy,
  error,
  children,
}: {
  pending: boolean;
  disabled?: boolean;
  busy: string;
  error: Error | null;
  children: ReactNode;
}) {
  return (
    <>
      <Button type="submit" disabled={pending || disabled} aria-busy={pending}>
        {pending ? busy : children}
      </Button>
      <p role="alert" data-failed={Boolean(error)}>
        {error && explain(error)}
      </p>
    </>
  );
}

export function AccountForm({ mode }: { mode: AccountMode }) {
  const client = useQueryClient();
  const session = useSession();
  const { email: user, mail, full, clerk } = session.data ?? {};
  const { title, intro, action, busy } = copy[mode];
  const creating = mode === "signup";
  const [draft, setDraft] = useState<Fields>();
  const [visible, setVisible] = useState(false);
  const [byPassword, setByPassword] = useState(() => lastWay() === "password");
  // With email on, only someone who asks for it logs in with a password.
  const byLink =
    Boolean(mail) && (creating || (mode === "login" && !byPassword));
  const onSettled = () => client.invalidateQueries({ queryKey: sessionKey });
  const requestEmail = async ({ name = "", email }: Fields) => {
    if (mode === "forgot") await api.forgotPassword(email);
    else if (creating) await api.register(name, email);
    else await api.emailLogin(email);
  };
  const resend = useMutation({ mutationFn: requestEmail });

  const submit = useMutation({
    mutationFn: async ({ name = "", email, password = "" }: Fields) => {
      if (mode === "forgot" || byLink) await requestEmail({ name, email });
      else if (mode === "password")
        await api.setPassword(email, inLink().get("token") ?? "", password);
      else if (creating) await api.register(name, email, password);
      else await api.login(email, password);
    },
    onSuccess: () => {
      if (mode === "password") window.location.replace("/app");
      else if (mode === "login" && !byLink) remember("password");
    },
    onSettled,
  });
  const enter = useMutation({
    mutationFn: ({
      email,
      proof,
    }: {
      email: string;
      proof: Parameters<typeof api.loginByEmail>[1];
    }) => api.loginByEmail(email, proof),
    onSuccess: () => {
      remember("link");
      history.replaceState(null, "", location.pathname);
    },
    onSettled,
  });
  const leave = useMutation({
    mutationFn: ({ provider, key }: { provider: Provider; key: string }) =>
      leaveFor(provider, key, creating ? "/signup" : "/login"),
  });
  const back = useMutation({
    mutationFn: ({ key }: { provider: Provider; key: string }) =>
      comeBack(key, (token) => api.loginByClerk(token, creating)),
    onSuccess: (_, { provider }) => remember(provider),
    onSettled: () => {
      // A refresh must not repeat the provider exchange.
      history.replaceState(null, "", location.pathname);
      return onSettled();
    },
  });

  const byMail = mode === "forgot" || mode === "password";
  const elsewhere =
    mode === "password"
      ? session.data && !mail && "/login"
      : user &&
        mode !== "forgot" &&
        (session.data?.onboarding ? "/welcome" : "/app");
  // A form that logged someone in stays, still busy, until the next page.
  const entered = Boolean(elsewhere) && (submit.isSuccess || enter.isSuccess);
  const awaitingSession =
    !user &&
    (enter.isSuccess ||
      back.isSuccess ||
      (submit.isSuccess && !byMail && !byLink));
  useEffect(() => {
    if (elsewhere) window.location.replace(elsewhere);
  }, [elsewhere]);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const provider = (["google", "github"] as const).find((p) => query.has(p));
    if (clerk && provider && !user && !byMail)
      back.mutate({ provider, key: clerk });
  }, [clerk]);
  useEffect(() => {
    // Pasting an emailed link into this tab changes no more than the fragment.
    const reload = () => location.reload();
    window.addEventListener("hashchange", reload);
    return () => window.removeEventListener("hashchange", reload);
  }, []);

  // The heading is in the first HTML, for slow connections and search engines.
  if (session.isPending && !byMail)
    return (
      <Screen title={title} intro={intro}>
        <p role="status">Checking your session</p>
      </Screen>
    );
  if (
    session.isPending ||
    ((!session.data || awaitingSession) && session.isFetching) ||
    (elsewhere && !entered)
  )
    return <p role="status">Checking your session</p>;
  if ((!session.data && session.isError) || awaitingSession)
    return (
      <Screen
        announce
        title="We couldn’t check your session"
        intro={
          session.isError
            ? "Check your connection and try again."
            : "Allow cookies for this site, then try again or start a new login."
        }
      >
        <Button className="mt-7 w-full" onClick={() => void session.refetch()}>
          Try again
        </Button>
        {awaitingSession && (
          <p className="auth-switch mt-4">
            <a href="/login">Start a new login</a>
          </p>
        )}
      </Screen>
    );
  if (mode === "forgot" && session.data && !mail)
    return (
      <Screen
        title={title}
        intro="This server does not send email, so it cannot reset a password."
      >
        <p className="auth-intro">
          Whoever runs it can{" "}
          <a href={`${repo}/blob/main/docs/email.md`}>turn email on</a>.
        </p>
        <p className="auth-intro">
          <a href="/login">Back to login</a>
        </p>
      </Screen>
    );
  if (back.isPending || back.isSuccess)
    return (
      <p role="status">
        Finishing your login with {providers[back.variables.provider]}
      </p>
    );

  if (creating && full && !user)
    return (
      <Screen
        title="New accounts are closed"
        intro="This server takes no more accounts. Stylenome is free and open source, so you can run your own."
      >
        <a
          className={buttonVariants({ className: "mt-7 w-full" })}
          href={`${repo}#quick-start`}
        >
          Run your own copy
        </a>
        <p className="auth-switch mt-4">
          Already have an account? <a href="/login">Log in</a>
        </p>
      </Screen>
    );

  // The server never gets past the lines above, so the link is readable here.
  const link = inLink();
  const token = link.get("token");
  const address = link.get("email") ?? "";
  const validEmail = address.length <= 254 && regexes.email.test(address);
  if (
    (mode === "password" ||
      (mode === "login" && (link.has("token") || link.has("email")))) &&
    (!validEmail || !token || !/^[\w-]{43}$/.test(token))
  )
    return (
      <Screen
        title="This link is incomplete"
        intro="Open the link in your email again, or request a new one."
      >
        <p className="auth-intro">
          <a href={mode === "password" ? "/forgot" : "/login"}>
            Request a new link
          </a>
        </p>
      </Screen>
    );
  if (mode === "login" && token)
    return (
      <Screen title="Log in" intro={`Continue as ${address}.`}>
        {/* A click, because mail scanners open links and would use them up. */}
        <form
          className="scan-form login-form"
          onSubmit={(event) => {
            event.preventDefault();
            enter.mutate({ email: address, proof: { token } });
          }}
        >
          <Submit
            pending={enter.isPending || entered}
            busy="Logging in…"
            error={enter.error}
          >
            Log in
          </Submit>
          {loginStorage}
        </form>
        <p className="auth-switch">
          Not you, or an old link? <a href="/login">Start again</a>
        </p>
      </Screen>
    );
  if (submit.isSuccess && (byLink || mode === "forgot")) {
    const { name = "", email } = submit.variables;
    const pending = resend.isPending || enter.isPending || entered;
    return (
      <Screen
        announce
        title="Check your inbox"
        intro={
          creating
            ? `We sent a link and a code to ${email}. Both work for an hour.`
            : byLink
              ? `If ${email} has an account, use the login link or code within an hour.`
              : `If ${email} has an account, a link to choose a new password is on the way. It works for an hour.`
        }
      >
        {!creating && !full && !user && (
          <p className="auth-intro">
            Haven’t registered yet?{" "}
            <a href={signupPath(email)}>Create account</a>
          </p>
        )}
        {byLink && (
          <form
            className="scan-form login-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (pending) return;
              resend.reset();
              const typed = new FormData(event.currentTarget).get("code");
              const code = String(typed).replace(/\s/g, "");
              enter.mutate({ email, proof: { code } });
            }}
          >
            <label htmlFor="code">Or enter the code from the email</label>
            <input
              id="code"
              name="code"
              className="login-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\s*\d{4}\s?\d{4}\s*"
              title="The 8 digits from the email"
              placeholder="1234 5678"
              required
            />
            <Submit
              disabled={resend.isPending}
              pending={enter.isPending || entered}
              busy="Logging in…"
              error={enter.error}
            >
              Log in
            </Submit>
          </form>
        )}
        <div className="auth-options mt-4">
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              enter.reset();
              resend.mutate({ name, email });
            }}
          >
            {resend.isPending ? "Sending…" : "Send another email"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setDraft({ name, email });
              submit.reset();
              resend.reset();
              enter.reset();
            }}
          >
            Edit email
          </button>
        </div>
        {resend.error && (
          <p role="alert" className="text-danger">
            {explain(resend.error)}
          </p>
        )}
        <p role="status" className="auth-switch mt-3">
          {resend.isSuccess
            ? "Request received. Check your inbox and spam folder."
            : "No email yet? Check your spam folder."}
        </p>
      </Screen>
    );
  }

  const error = submit.error ?? leave.error ?? back.error ?? session.error;
  const reason =
    error instanceof ApiRequestError ? error.response.code : undefined;
  const choosing = mode === "password" || (creating && !mail);
  return (
    <Screen
      title={title}
      intro={
        creating && mail
          ? "We will email you a link to confirm your address."
          : intro
      }
    >
      {clerk && !byMail && (
        <div className="auth-providers">
          {(["google", "github"] as const).map((provider) => (
            <Button
              key={provider}
              variant="outline"
              disabled={leave.isPending || submit.isPending}
              onClick={() => leave.mutate({ provider, key: clerk })}
            >
              <ProviderMark provider={provider} />
              Continue with {providers[provider]}
              <LastUsed way={provider} />
            </Button>
          ))}
          <p className="storage-note">
            Google and GitHub logins use Clerk, which stores its own cookies.
            Some stay for more than a year.
          </p>
          {creating && (
            <p className="policy-acceptance">
              By continuing with Google or GitHub, you accept the {policies}
            </p>
          )}
          <p className="auth-divider">or</p>
        </div>
      )}
      <form
        className="scan-form login-form"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const fields = Object.fromEntries(new FormData(event.currentTarget));
          if (!submit.isPending && !leave.isPending) {
            back.reset();
            leave.reset();
            submit.mutate(fields as unknown as Fields);
          }
        }}
      >
        {creating && (
          <>
            <label htmlFor="name">Name</label>
            <input
              id="name"
              name="name"
              autoComplete="name"
              defaultValue={draft?.name}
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
          ref={draft ? focus : undefined}
          defaultValue={
            draft?.email ??
            (mode === "password" || (creating && validEmail)
              ? address
              : (user ?? ""))
          }
          maxLength={254}
          readOnly={mode === "password"}
          required
        />
        {(choosing || (mode === "login" && !byLink)) && (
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
            {choosing && <p id="password-hint">At least 12 characters</p>}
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
              <label htmlFor="accept-policies">I accept the</label> {policies}
            </span>
          </div>
        )}
        <Submit
          disabled={leave.isPending}
          pending={submit.isPending || entered}
          busy={byLink ? "Sending link…" : busy}
          error={error}
        >
          {mode === "login" && byLink ? "Email me a login link" : action}
          {mode === "login" && <LastUsed way={byLink ? "link" : "password"} />}
        </Submit>
        {mode === "login" && mail && (
          <div className="auth-options">
            <a href="/forgot">Forgot password?</a>
            <button
              type="button"
              disabled={submit.isPending || leave.isPending}
              onClick={() => {
                submit.reset();
                back.reset();
                leave.reset();
                setVisible(false);
                setByPassword(!byPassword);
              }}
            >
              {byPassword
                ? "Email me a login link instead"
                : "Use a password instead"}
            </button>
          </div>
        )}
        {mode !== "forgot" && loginStorage}
      </form>
      {mode === "password" ? (
        <p className="auth-switch">
          Link not working? <a href="/forgot">Request a new one</a>
        </p>
      ) : mode === "login" && full ? (
        <p className="auth-switch">New accounts are closed on this server.</p>
      ) : mode === "login" ? (
        <>
          <p className="auth-divider">
            {reason === "NO_ACCOUNT"
              ? "Register to continue"
              : reason === "INVALID_LOGIN"
                ? "Haven’t registered this email yet?"
                : "New to Stylenome?"}
          </p>
          <a
            className={buttonVariants({
              variant: "outline",
              className: "w-full",
            })}
            href={signupPath(
              reason === "INVALID_LOGIN" ? submit.variables?.email : undefined,
            )}
          >
            Create account
          </a>
        </>
      ) : (
        <p className="auth-switch">
          {creating ? "Already have an account? " : "Remembered it? "}
          <a href="/login">Log in</a>
        </p>
      )}
    </Screen>
  );
}
