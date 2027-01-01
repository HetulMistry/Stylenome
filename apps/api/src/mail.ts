import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { DomainError } from "@stylenome/errors";
import type { createLogger } from "@stylenome/logger";
import { Resend } from "resend";

/** Sends the published Resend template `stylenome-<name>` (see docs/email.md). */
export type SendMail = (
  to: string,
  name:
    | "login"
    | "admin-login"
    | "register"
    | "sign-up"
    | "password-reset"
    | "password-changed",
  path: string,
  code?: string,
) => Promise<void>;

export function openMail(
  key: string | undefined,
  origin: string,
  logger: Pick<ReturnType<typeof createLogger>, "info" | "error">,
): SendMail | undefined {
  if (!key) return;
  const resend = new Resend(key);
  return async (to, name, path, code) => {
    // Links use the configured origin. A request could forge its Host header.
    const link = new URL(path, origin);
    const variables = {
      SITE: link.host,
      LINK: link.href,
      ...(code ? { CODE: code } : {}),
    };
    // One key for all tries, so that Resend sends the email once.
    const idempotencyKey = randomUUID();
    for (let attempt = 1; ; attempt++) {
      const { data, error, headers } = await resend.emails.send(
        { to, template: { id: `stylenome-${name}`, variables } },
        { idempotencyKey, signal: AbortSignal.timeout(5000) },
      );
      if (data)
        return logger.info({ emailId: data.id, template: name }, "Email sent");
      const { statusCode: status, message: reason } = error;
      if (attempt < 3 && (!status || status === 429 || status >= 500)) {
        const seconds = Number(headers?.["retry-after"]) || attempt;
        await wait(Math.min(seconds, 5) * 1000);
        continue;
      }
      logger.error({ template: name, status, reason }, "Email not sent");
      throw new DomainError(
        "MAIL_FAILED",
        "The email could not be sent. Try again in a few minutes.",
        502,
      );
    }
  };
}
