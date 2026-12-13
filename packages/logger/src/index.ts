import { pino } from "pino";

export function createLogger(service: string, level: string) {
  return pino({
    level,
    base: { service },
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "databaseUrl",
    ],
  });
}
