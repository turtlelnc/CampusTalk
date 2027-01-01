import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
const release = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
export default defineConfig(async ({ mode }) => ({
  define: {
    __CAMPUS_VERSION__: JSON.stringify(
      "v" + release.version + " · " + release.buildNumber,
    ),
  },
  esbuild: { jsx: "automatic" as const },
  server: {
    proxy:
      mode !== "mock" && process.env.GATEWAY
        ? { "/api": process.env.GATEWAY }
        : undefined,
  },
  plugins: mode === "mock" ? [(await import("./mock/server")).mock()] : [],
}));
