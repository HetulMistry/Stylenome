import { loadEnvFile } from "node:process";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import { apiOriginSchema, defaultApiOrigin } from "./lib/env";

try {
  loadEnvFile("../../.env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const apiOrigin = apiOriginSchema.parse(
  process.env.PUBLIC_STYLENOME_API_URL ??
    process.env.NEXT_PUBLIC_STYLENOME_API_URL ??
    defaultApiOrigin,
);

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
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
