import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 20000,
  use: {
    locale: "zh-CN",
    baseURL: "http://127.0.0.1:5272",
    channel: process.env.SYSTEM_CHROME ? "chrome" : undefined,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    actionTimeout: 4500,
  },
  webServer: {
    command: "pnpm dev:mock --host 127.0.0.1 --port 5272 --strictPort",
    url: "http://127.0.0.1:5272",
    reuseExistingServer: false,
  },
});
