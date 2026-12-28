import { ApiRequestError, createApiClient } from "@stylenome/api-client";

// Validated in astro.config.ts and embedded in both bundles by Vite.
declare const __STYLENOME_API_ORIGIN__: string;
export const api = createApiClient(__STYLENOME_API_ORIGIN__);

/** Reads a website address the way people type it, such as example.com. */
export function siteAddress(input: string) {
  const value = input.trim();
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(value)
    ? value
    : `https://${value}`;
  if (value && URL.canParse(url)) return url;
  throw new ApiRequestError(
    {
      code: "INVALID_URL",
      message: "Enter a website address, such as example.com",
      requestId: "",
    },
    400,
  );
}
