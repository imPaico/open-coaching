import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/demo-browser",
  testIgnore: "**/._*",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:4183",
    viewport: { width: 1487, height: 1000 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "npm run dev -- --host 127.0.0.1 --port 4183 --strictPort",
      url: "http://127.0.0.1:4183",
      reuseExistingServer: false,
    },
    {
      command: "npm run preview -- --host 127.0.0.1 --port 4184 --strictPort",
      url: "http://127.0.0.1:4184",
      reuseExistingServer: false,
    },
  ],
});
