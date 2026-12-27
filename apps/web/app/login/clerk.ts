import { api } from "../../lib/api";

export const providers = { google: "Google", github: "GitHub" } as const;
export type Provider = keyof typeof providers;

/** The part of Clerk's browser script that these two buttons need. */
interface ClerkScript {
  load(): Promise<void>;
  client: {
    signIn: {
      authenticateWithRedirect(options: {
        strategy: `oauth_${Provider}`;
        redirectUrl: string;
        redirectUrlComplete: string;
      }): Promise<void>;
    };
  };
  session?: { getToken(): Promise<string | null>; end(): Promise<unknown> };
  handleRedirectCallback(
    options: object,
    navigate: (to: string) => Promise<unknown>,
  ): Promise<unknown>;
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
  if (!clerk.session) await clerk.handleRedirectCallback({}, async () => {});
  const token = await clerk.session?.getToken();
  if (!token) throw new Error("Clerk returned no session.");
  try {
    await api.loginByClerk(token, signup);
  } finally {
    await clerk.session?.end().catch(() => {});
  }
}
