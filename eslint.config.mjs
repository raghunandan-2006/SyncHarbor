import js from "@eslint/js";
import ts from "typescript-eslint";
const boundary = (files, patterns) => ({
  files,
  rules: { "no-restricted-imports": ["error", { patterns }] },
});
export default [
  {
    ignores: [
      "**/dist/**",
      "**/generated/**",
      ".local/**",
      ".review/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly", URL: "readonly" },
    },
  },
  boundary(
    ["apps/web/src/**"],
    [
      "node:*",
      "**/api/**",
      "@syncharbor/api",
      "@prisma/*",
      "pg",
      "express",
      "@nestjs/*",
    ],
  ),
  boundary(
    ["apps/api/src/**"],
    ["**/web/**", "@syncharbor/web", "react", "react-dom"],
  ),
  boundary(["packages/contracts/**"], ["*"]),
];
