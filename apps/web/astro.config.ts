import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadEnvFile } from "node:process";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import { previewScript } from "@stylenome/dna";
import { sidebarScript } from "./app/ui/sidebar-script";
import { themeScript } from "./app/ui/theme-script";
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

// Clerk serves a live site from `clerk.` in front of its domain.
const clerk = siteUrl
  ? `https://clerk.${new URL(siteUrl).hostname}`
  : "https://*.clerk.accounts.dev";
/** Its protection against automated logins. */
const clerkGuard = "https://*.protect.clerk.com";
// Astro adds the hashes of its own scripts. These are written into pages as is.
const errorPage = readFileSync(
  new URL("./app/50x.html", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");
const inlineScripts = [
  themeScript,
  sidebarScript,
  previewScript,
  ...[...errorPage.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, script]) => script!,
  ),
];

export default defineConfig({
  ...(siteUrl ? { site: originSchema.parse(siteUrl) } : {}),
  // Pages are written at build time. The screens that read the address
  // themselves are rendered on request.
  output: "static",
  markdown: { syntaxHighlight: false },
  // A page is sent once it is complete, so one that breaks can still answer 500.
  // None of them waits for data, so streaming would not show anything sooner.
  adapter: node({
    mode: "standalone",
    experimentalDisableStreaming: true,
    // Sends the policy below as a header, also with prerendered pages.
    staticHeaders: true,
  }),
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "base-uri 'none'",
        "object-src 'none'",
        "form-action 'self'",
        `connect-src 'self' ${apiOrigin} ${clerk} ${clerkGuard}`,
        `img-src 'self' data: blob: ${apiOrigin}`,
        `media-src 'self' blob: ${apiOrigin}`,
        `frame-src 'self' ${apiOrigin}`,
        "worker-src 'self' blob:",
      ],
      scriptDirective: {
        resources: ["'self'", clerk, clerkGuard],
        hashes: inlineScripts.map(
          (script) =>
            `sha256-${createHash("sha256").update(script).digest("base64")}` as const,
        ),
      },
      // Designs are shown in their own colors through style attributes and the
      // style elements of a sample page, which no hash can know.
      styleDirective: {
        resources: [
          "'self'",
          { resource: "'self'", kind: "element" },
          { resource: "'unsafe-inline'", kind: "element" },
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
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
    server: {
      strictPort: true,
      // The admin page calls its own address, as it does behind Nginx.
      proxy: { "/api/v1/admin": apiOrigin },
    },
    define: {
      __STYLENOME_API_ORIGIN__: JSON.stringify(apiOrigin),
    },
  },
});
