import { resolve } from "node:path";
import { z } from "zod";

const environment = z.object({
  STYLENOME_HOST: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
  STYLENOME_API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  STYLENOME_WEB_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .default("http://127.0.0.1:3000"),
  /** Runs public scans in a container of its own. */
  STYLENOME_SCANNER_URL: z
    .union([z.literal(""), z.url({ protocol: /^http$/ })])
    .optional(),
  /** Set when every request comes through the bundled Nginx gateway. */
  STYLENOME_TRUST_PROXY: z.enum(["", "0", "1"]).optional(),
  /** Lets anyone who reaches a server create an account. Needs email. */
  STYLENOME_OPEN_SIGNUP: z.enum(["", "0", "1"]).optional(),
  /** Turns on email through Resend. Without it, nothing leaves the server. */
  RESEND_API_KEY: z.string().optional(),
  /** Both turn on Google and GitHub logins through Clerk. */
  CLERK_PUBLISHABLE_KEY: z.string().optional(),
  CLERK_SECRET_KEY: z.string().optional(),
  /** The addresses that open the admin panel, by comma. Off without one. */
  STYLENOME_ADMIN_EMAIL: z
    .string()
    .transform((list) => list.split(",").map((email) => email.trim()))
    .transform((emails) => emails.filter(Boolean))
    .pipe(z.array(z.email().toLowerCase()))
    .optional(),
  /** Where the admin panel is served. The web origin by default. */
  STYLENOME_ADMIN_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  STORAGE_ROOT: z.string().min(1).default("./data"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});
const connection = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }),
});
const optionalConnections = z.object({
  MONGODB_URL: z.url({ protocol: /^mongodb(?:\+srv)?$/ }).optional(),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
});

export function loadConfig(env = process.env, root = "../..") {
  const values = environment.parse(env);
  return {
    ...values,
    STORAGE_ROOT: resolve(root, values.STORAGE_ROOT),
  };
}

export function databaseUrl(env = process.env): string {
  return connection.parse(env).DATABASE_URL;
}

/** MongoDB turns on database storage in local mode. Redis shares counts. */
export function optionalUrls(env = process.env) {
  return optionalConnections.parse({
    MONGODB_URL: env.MONGODB_URL || undefined,
    REDIS_URL: env.REDIS_URL || undefined,
  });
}
