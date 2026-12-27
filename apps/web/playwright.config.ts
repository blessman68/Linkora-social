import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Retries also stay on outside CI when the flaky-detection fixtures run,
  // because their flaky case only passes on a retry attempt.
  retries:
    process.env.CI || process.env.E2E_FLAKY_FIXTURES === "1" ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  // The JSON report is the machine-readable runner report consumed by
  // scripts/e2e-flaky-summary.js, which lists tests that only passed on a
  // retry in the CI job summary. It lands inside playwright-report/ so the
  // existing artifact upload step ships it with the HTML assets.
  reporter: [
    ["list"],
    ["json", { outputFile: "playwright-report/test-results.json" }],
  ],
  expect: {
    // Generous default: E2E runs share one Next.js server, so assertions must
    // tolerate event-loop stalls caused by parallel test workers.
    timeout: 15_000,
  },
  use: {
    baseURL: "http://127.0.0.1:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm start --hostname 127.0.0.1",
    url: "http://127.0.0.1:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
