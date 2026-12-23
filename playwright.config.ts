import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 8181;
const dataDir = mkdtempSync(join(tmpdir(), "solarlog-e2e-"));
// Use a preinstalled Chromium when the matching Playwright browser is not downloaded.
const chromium =
  process.env.PW_CHROMIUM_PATH ??
  (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);

/** UI tests: the real server serves the built UI; most tests stub /api in the browser. */
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, locale: "de-DE", timezoneId: "Europe/Berlin", trace: "off" },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], launchOptions: chromium ? { executablePath: chromium } : {} },
    },
  ],
  webServer: {
    command: "npm run build && npm run build:web && node dist/main.js",
    url: `http://localhost:${PORT}/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      HTTP_PORT: String(PORT),
      DATA_DIR: dataDir,
      ADMIN_PASSWORD: "e2e-secret",
      TIMEZONE: "Europe/Berlin",
    },
  },
});
