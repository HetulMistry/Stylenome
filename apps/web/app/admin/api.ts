import { createApiClient } from "@stylenome/api-client";

// Always the address of this page, so the admin cookie stays on its own host.
export const api = createApiClient(location.origin);
export const adminKey = ["admin"];
