import { resolve } from "node:path";
import { z } from "zod";

const environment = z.object({
  STYLENOME_HOST: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
  STYLENOME_API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  STYLENOME_WEB_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .default("http://127.0.0.1:3000"),
  STORAGE_ROOT: z.string().min(1).default("./data"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});
const connection = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }),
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
