import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  {
    ignores: [
      "**/dist/**",
      "**/.astro/**",
      "**/.next/**",
      "**/next-env.d.ts",
      ".turbo/**",
      "data/**",
      "playwright-report/**",
      "test-results/**",
      "apps/web/.agents/skills/**",
    ],
  },
  {
    ...js.configs.recommended,
    files: ["**/*.{js,mjs}"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        performance: "readonly",
        fetch: "readonly",
        URL: "readonly",
        AbortSignal: "readonly",
      },
    },
  },
  ...tseslint.configs.recommended,
];
