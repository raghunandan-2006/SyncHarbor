import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:4417";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 90000,
  retries: 0,
  workers: 2,
  use: {
    actionTimeout: 6500,
    baseURL,
    viewport: { width: 1440, height: 940 },
    colorScheme: "light",
  },
  projects: ["chromium", "firefox", "webkit"].map((browserName) => ({
    name: browserName,
    use: { browserName: browserName as "chromium" | "firefox" | "webkit" },
  })),
  webServer: {
    command: "node scripts/serve.mjs --preview",
    env: { SYNCHARBOR_BROWSER: "1", SYNCHARBOR_ENV: "test" },
    url: baseURL,
    timeout: 30000,
    reuseExistingServer: false,
  },
});
