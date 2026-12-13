import { z } from "zod";

export const apiOriginSchema = z
  .url({
    protocol: /^https?$/,
    normalize: true,
  })
  .refine((value) => {
    const url = new URL(value);
    return url.href === `${url.origin}/`;
  }, "Enter an HTTP origin without credentials, a path, or a query.");

export const defaultApiOrigin = "http://127.0.0.1:4000";
