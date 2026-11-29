import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_DATABASE_URL } from "./e2e/support/env";

/**
 * End-to-end tests: a real browser against a PRODUCTION build of the app.
 *
 *   npm run test:e2e   (= npx playwright test)
 *
 * Playwright starts `npm run e2e:server`, which
 *   1. recreates prisma/e2e.db (guarded) and seeds it,
 *   2. runs `next build` into .next-e2e (so your dev server's .next is untouched),
 *   3. runs `next start` on port 3200.
 * The settings below are given to THAT process only. Nothing here is a real
 * secret: the session secret and the seeded users' password are random per
 * run unless you set E2E_AUTH_SECRET / E2E_PASSWORD yourself.
 */

// Set once in the main process; worker processes inherit them.
process.env.E2E_PASSWORD ??= `e2e-${randomBytes(12).toString("base64url")}`;
process.env.E2E_AUTH_SECRET ??= randomBytes(32).toString("base64url");
// Specs that look at the database directly use the e2e database (and are guarded).
process.env.DATABASE_URL = E2E_DATABASE_URL;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  // One shared SQLite database and one server: run tests one after another.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run e2e:server",
    url: `${E2E_BASE_URL}/login`,
    reuseExistingServer: true, // TEMP-DEBUG
    timeout: 600_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      AUTH_SECRET: process.env.E2E_AUTH_SECRET,
      AUTH_TRUST_HOST: "true",
      E2E_PASSWORD: process.env.E2E_PASSWORD,
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_TELEMETRY_DISABLED: "1",
      // e2e never calls the real GitHub API, even if .env enables the sync
      GITHUB_SYNC_ENABLED: "false",
      GITHUB_TOKEN: "",
    },
  },
});
