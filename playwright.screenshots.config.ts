import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

const [chromium] = base.projects!;

/** Renders the pictures for the README: `npm run screenshots`. */
export default defineConfig({
  ...base,
  testMatch: "screenshots.ts",
  projects: [
    {
      ...chromium,
      use: {
        ...chromium!.use,
        viewport: { width: 1200, height: 800 },
        deviceScaleFactor: 2,
        // The browser takes the format of date fields from its environment.
        launchOptions: {
          ...chromium!.use!.launchOptions,
          env: { ...process.env, LANGUAGE: "de" } as Record<string, string>,
        },
      },
    },
  ],
});
