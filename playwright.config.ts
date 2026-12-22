import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests of the real frontend, in WebKit (the engine behind the
 * macOS and Linux web views), against a fake backend: see
 * tests/e2e/support/fake-backend.ts. Run with `pnpm test:e2e`.
 *
 * These cover the app's own flows. Native windows (menu bar, save dialog,
 * macOS prompts), the real file watcher and the CSP are outside a browser and
 * stay in the manual smoke.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: 0,
  // Quiet by default: one line per test, details only for failures.
  reporter: process.env.CI ? [["github"], ["line"]] : "line",
  use: {
    baseURL: "http://localhost:1420",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } },
    },
  ],
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" },
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
