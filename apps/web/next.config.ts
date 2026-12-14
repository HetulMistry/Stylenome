import { loadEnvFile } from "node:process";
import type { NextConfig } from "next";
import { apiOriginSchema, defaultApiOrigin } from "./lib/env";

try {
  loadEnvFile("../../.env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

process.env.NEXT_TELEMETRY_DISABLED ??= "1";
apiOriginSchema.parse(
  process.env.NEXT_PUBLIC_STYLENOME_API_URL ?? defaultApiOrigin,
);

const config: NextConfig = { poweredByHeader: false, devIndicators: false };
export default config;
