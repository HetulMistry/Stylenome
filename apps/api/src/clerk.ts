import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { z } from "zod";
import { DomainError } from "@stylenome/errors";

/** Proves who came back from Google or GitHub. Sessions stay our own. */
export interface Clerk {
  key: string;
  /** `from` is the page that logged in, the web app when left out. */
  identify(
    token: string,
    from?: string,
  ): Promise<{ email: string; name: string }>;
}

const userSchema = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  username: z.string().nullish(),
  primary_email_address_id: z.string().nullable(),
  email_addresses: z.array(
    z.object({
      id: z.string(),
      email_address: z.email().toLowerCase(),
      verification: z.object({ status: z.string() }).nullable(),
    }),
  ),
});
const unfinished = () =>
  new DomainError("LOGIN_FAILED", "That login did not finish. Try again.", 401);

export function openClerk(
  key: string | undefined,
  secret: string | undefined,
  origin: string,
): Clerk | undefined {
  if (!key && !secret) return;
  if (!key || !secret)
    throw new Error(
      "Set both CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY, or neither.",
    );
  // The public key spells the address of the instance and ends it with a "$".
  const host = Buffer.from(key.split("_")[2] ?? "", "base64").toString();
  const issuer = `https://${host.slice(0, -1)}`;
  const keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", issuer));
  return {
    key,
    async identify(token, from = origin) {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["RS256"],
        issuer,
        requiredClaims: ["exp", "sub"],
      }).catch((error: unknown) => {
        throw error instanceof errors.JOSEError ? unfinished() : error;
      });
      // Issued to a page of ours, not to another site that uses the same Clerk.
      if (payload.azp !== from) throw unfinished();
      const response = await fetch(
        `https://api.clerk.com/v1/users/${encodeURIComponent(payload.sub!)}`,
        {
          headers: { authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!response.ok)
        throw new Error(`Clerk answered ${response.status} for a user.`);
      const user = userSchema.parse(await response.json());
      const email = user.email_addresses.find(
        ({ id }) => id === user.primary_email_address_id,
      );
      // The token only says that some address is verified, maybe not this one.
      if (email?.verification?.status !== "verified")
        throw new DomainError(
          "EMAIL_UNVERIFIED",
          "Verify the email address of that account first.",
          403,
        );
      const name =
        [user.first_name, user.last_name].filter(Boolean).join(" ") ||
        user.username ||
        email.email_address.split("@")[0]!;
      return { email: email.email_address, name: name.slice(0, 80) };
    },
  };
}
