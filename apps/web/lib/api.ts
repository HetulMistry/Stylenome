import { createApiClient } from "@stylenome/api-client";

// Validated in astro.config.ts and embedded in both bundles by Vite.
declare const __STYLENOME_API_ORIGIN__: string;
export const api = createApiClient(__STYLENOME_API_ORIGIN__);
