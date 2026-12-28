import { api } from "../../lib/api";

export const providers = { google: "Google", github: "GitHub" } as const;
export type Provider = keyof typeof providers;

/** The part of Clerk's browser script that these two buttons need. */
interface ClerkScript {
  load(): Promise<void>;
  client: {
    signIn: Attempt & {
      firstFactorVerification: { status: string | null };
      authenticateWithRedirect(options: {
        strategy: `oauth_${Provider}`;
        redirectUrl: string;
        redirectUrlComplete: string;
      }): Promise<void>;
    };
    signUp: { create(options: { transfer: true }): Promise<Attempt> };
  };
  session?: { getToken(): Promise<string | null>; end(): Promise<unknown> };
  setActive(options: { session: string }): Promise<void>;
}
interface Attempt {
  createdSessionId: string | null;
}

/** Loads the script from Clerk itself, and only once someone needs it. */
async function openClerk(key: string) {
  const page = window as unknown as { Clerk?: ClerkScript };
  if (!page.Clerk) {
    const script = document.createElement("script");
    // The public key spells the address of the instance and ends it with "$".
    const host = atob(key.split("_")[2] ?? "").slice(0, -1);
    script.src = `https://${host}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`;
    script.crossOrigin = "anonymous";
    script.dataset.clerkPublishableKey = key;
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    await page.Clerk!.load();
  }
  return page.Clerk!;
}

/** Leaves for Google or GitHub, which come back to `page`. */
export async function leaveFor(provider: Provider, key: string, page: string) {
  const clerk = await openClerk(key);
  await clerk.session?.end();
  const back = `${location.origin}${page}?${provider}`;
  await clerk.client.signIn.authenticateWithRedirect({
    strategy: `oauth_${provider}`,
    redirectUrl: back,
    redirectUrlComplete: back,
  });
}

/** Trades Clerk's session for one of our own, which is the only one used. */
export async function comeBack(key: string, signup: boolean) {
  const clerk = await openClerk(key);
  if (!clerk.session) {
    const { signIn, signUp } = clerk.client;
    // Clerk's own callback would leave this page before the trade below.
    const { createdSessionId } =
      signIn.firstFactorVerification.status === "transferable"
        ? // New to Clerk, so the login that Google confirmed becomes a sign-up.
          await signUp.create({ transfer: true })
        : signIn;
    if (createdSessionId) await clerk.setActive({ session: createdSessionId });
  }
  const token = await clerk.session?.getToken();
  if (!token) throw new Error("Clerk returned no session.");
  try {
    await api.loginByClerk(token, signup);
  } finally {
    await clerk.session?.end().catch(() => {});
  }
}
