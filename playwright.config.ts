import { defineConfig } from "@playwright/test";
const localURL = "http://127.0.0.1:4181";
export default defineConfig({
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "npm run preview -- --host 127.0.0.1 --port 4181 --strictPort",
        url: localURL,
        reuseExistingServer: !process.env.CI,
      },
  testDir: "./tests/browser",
  testIgnore: "**/._*",
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? localURL,
    viewport: { width: 1487, height: 1058 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
