import { loadEnvFile } from "node:process";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import { originSchema, defaultApiOrigin } from "./lib/env";

try {
  loadEnvFile("../../.env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const apiOrigin = originSchema.parse(
  process.env.PUBLIC_STYLENOME_API_URL ??
    process.env.NEXT_PUBLIC_STYLENOME_API_URL ??
    defaultApiOrigin,
);

// Unset, or passed on empty by Compose, on a private installation.
const siteUrl = process.env.PUBLIC_STYLENOME_SITE_URL;

export default defineConfig({
  ...(siteUrl ? { site: originSchema.parse(siteUrl) } : {}),
  // Pages are written at build time. The screens that read the address
  // themselves are rendered on request.
  output: "static",
  markdown: { syntaxHighlight: false },
  // A page is sent once it is complete, so one that breaks can still answer 500.
  // None of them waits for data, so streaming would not show anything sooner.
  adapter: node({ mode: "standalone", experimentalDisableStreaming: true }),
  integrations: [react()],
  server: { host: "127.0.0.1", port: 3000 },
  devToolbar: { enabled: false },
  vite: {
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Small files that every page shares cost more as requests than as
            // bytes, so React and the icons each stay in one file.
            groups: [
              {
                name: "react",
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
              { name: "icons", test: /node_modules[\\/]lucide-react[\\/]/ },
            ],
          },
        },
      },
    },
    // A fallback port would no longer match the API's allowed web origin.
    server: { strictPort: true },
    define: {
      __STYLENOME_API_ORIGIN__: JSON.stringify(apiOrigin),
    },
  },
});
