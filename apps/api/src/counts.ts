import { Redis } from "ioredis";
import { MemoryAttempts, RedisAttempts } from "./attempts.js";

export function openCounts(
  url: string | undefined,
  installation: string,
  onError: (error: unknown) => void,
) {
  if (!url) return { attempts: new MemoryAttempts(), close: async () => {} };
  // Limits must not disappear with Redis, so requests fail quickly instead.
  const client = new Redis(url, { maxRetriesPerRequest: 1 });
  client.on("error", onError);
  const prefix = `stylenome:${installation}:`;
  return {
    redis: { client, prefix },
    attempts: new RedisAttempts(client, prefix),
    close: async () => client.disconnect(),
  };
}
