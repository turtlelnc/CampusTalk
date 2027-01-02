import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";
process.env.CT_RUN ??= randomBytes(6).toString("hex");
process.env.CT_PASSWORD ??= randomBytes(24).toString("hex");
export default defineConfig({
  testDir: "live",
  workers: 1,
  timeout: 60000,
  use: {
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    baseURL: "http://127.0.0.1:5282",
    channel: process.env.SYSTEM_CHROME ? "chrome" : undefined,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    actionTimeout: 6000,
  },
  webServer: [
    {
      command: "pnpm --filter @campustalk/api exec tsx tests/browser-server.ts",
      url: "http://127.0.0.1:3282/api/v1/health",
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    },
    {
      command: "pnpm dev --host 127.0.0.1 --port 5282 --strictPort",
      url: "http://127.0.0.1:5282",
      env: { GATEWAY: "http://127.0.0.1:3282" },
      reuseExistingServer: false,
    },
  ],
});
