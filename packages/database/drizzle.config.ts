import { loadEnvFile } from "node:process";
import { defineConfig } from "drizzle-kit";

try {
  loadEnvFile("../../.env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./generated",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
