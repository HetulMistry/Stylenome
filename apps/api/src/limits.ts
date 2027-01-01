import { statfs } from "node:fs/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { maxSharedPages } from "@stylenome/contracts";
import { DomainError } from "@stylenome/errors";
import type { LocalAccounts } from "./auth.js";

/** What a server allows once more people than its owner use it. */
export const sharedLimits = {
  // Each may have ten sessions, saved together with three values per session.
  // PostgreSQL accepts 65,535 values at once.
  accounts: 2_000,
  // shortcut: every design stays in memory, about 350 KB each, load them on demand before raising this.
  designs: 2_000,
  designsEach: 25,
  repeatsEach: 3,
  scansEach: 1,
  scansAtOnce: 2,
  /** Scans of all accounts that run or wait. */
  scansInLine: 20,
  pages: maxSharedPages,
};
export type Limits = typeof sharedLimits & {
  /** A folder on the disk that scans fill. */
  disk: string;
};

export const minFreeBytes = 2 * 1024 ** 3;

/**
 * Counts what an account starts in a day on a shared server. Call it right
 * before the work, so that a request refused for another reason costs nothing.
 */
export function daily(
  app: FastifyInstance,
  account: LocalAccounts,
  name: string,
  max: number,
) {
  const count = app.createRateLimit({
    max,
    timeWindow: "1 day",
    keyGenerator: async ({ headers, id }: FastifyRequest) =>
      `${name}:${headers ? (await account.require(headers.cookie)).id : id}`,
  });
  return async (source: FastifyRequest | string) => {
    const { limits } = account;
    if (!limits) return;
    const { bavail, bsize } = await statfs(limits.disk);
    // A full disk would stop the databases too.
    if (bavail * bsize < minFreeBytes)
      throw new DomainError(
        "SERVER_FULL",
        "Stylenome is out of space right now. Try again later.",
        503,
      );
    // Scheduled work has no HTTP request. The limiter reads the key and route group.
    const use = await count(
      typeof source === "string"
        ? ({ id: source, routeOptions: {} } as FastifyRequest)
        : source,
    );
    if (use.isAllowed || !use.isExceeded) return;
    const hours = Math.ceil(use.ttlInSeconds / 3600);
    throw new DomainError(
      "DAILY_LIMIT",
      `You have used your ${max} ${name} for today. You can start more in ${hours === 1 ? "an hour" : `${hours} hours`}.`,
      429,
    );
  };
}
