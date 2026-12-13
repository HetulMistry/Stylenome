import { createApiClient } from "@stylenome/api-client";
import { apiOriginSchema, defaultApiOrigin } from "./env";

export const api = createApiClient(
  apiOriginSchema.parse(
    process.env.NEXT_PUBLIC_STYLENOME_API_URL ?? defaultApiOrigin,
  ),
);
