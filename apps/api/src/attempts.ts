import { createHash } from "node:crypto";
import type { Redis } from "ioredis";

const maxFailures = 5;
const failureWindow = 5 * 60_000;
const maxTracked = 1000;

/**
 * Counts login attempts before the password is checked, so that parallel
 * guesses cannot pass the limit together. A successful login clears the count.
 */
export interface Attempts {
  reserve(email: string, known: boolean): Promise<boolean>;
  clear(email: string): Promise<void>;
}

export class MemoryAttempts implements Attempts {
  private readonly counts = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly max = maxFailures,
    private readonly window = failureWindow,
  ) {}

  async reserve(email: string, known: boolean) {
    const now = Date.now();
    for (const [key, { until }] of this.counts)
      if (until <= now) this.counts.delete(key);
    const count = this.counts.get(email)?.count ?? 0;
    if (count >= this.max) return false;
    // Reserve room for all registered accounts even during unknown-email traffic.
    if (count || known || this.counts.size < maxTracked)
      this.counts.set(email, { count: count + 1, until: now + this.window });
    return true;
  }

  async clear(email: string) {
    this.counts.delete(email);
  }
}

// One step in Redis: a refused attempt does not extend the lock.
const reserveScript = `
local count = tonumber(redis.call("GET", KEYS[1]) or "0")
if count >= tonumber(ARGV[1]) then return 0 end
redis.call("SET", KEYS[1], count + 1, "PX", ARGV[2])
return 1`;

export class RedisAttempts implements Attempts {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  async reserve(email: string) {
    return (
      (await this.redis.eval(
        reserveScript,
        1,
        this.key(email),
        maxFailures,
        failureWindow,
      )) === 1
    );
  }

  async clear(email: string) {
    await this.redis.del(this.key(email));
  }

  private key(email: string) {
    return `${this.prefix}login:${createHash("sha256").update(email).digest("hex")}`;
  }
}
