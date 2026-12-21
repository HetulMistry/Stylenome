import { pino } from "pino";

interface LoggedRequest {
  method: string;
  url: string;
  host?: string;
  ip?: string;
}

/** A share token opens a design, so it must not be readable in the logs. */
export const hideShareToken = (url: string) =>
  url.replace(/(\/share\/)[^/?#]+/gi, "$1[redacted]");

export function createLogger(service: string, level: string) {
  return pino({
    level,
    base: { service },
    serializers: {
      req: ({ method, url, host, ip }: LoggedRequest) => ({
        method,
        url: hideShareToken(url),
        host,
        remoteAddress: ip,
      }),
    },
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "databaseUrl",
    ],
  });
}
