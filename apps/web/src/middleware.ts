import { defineMiddleware } from "astro:middleware";

export const onRequest = defineMiddleware(
  ({ url, request, redirect }, next) => {
    // The API checks the exact browser origin and uses SameSite=Strict cookies.
    if (
      import.meta.env.DEV &&
      (request.method === "GET" || request.method === "HEAD") &&
      url.origin === "http://localhost:3000" &&
      (process.env.STYLENOME_WEB_ORIGIN ?? "http://127.0.0.1:3000") ===
        "http://127.0.0.1:3000"
    ) {
      const target = new URL(url);
      target.hostname = "127.0.0.1";
      return redirect(target.href, 307);
    }
    return next();
  },
);
