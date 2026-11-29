// Runs before every test file. Stops the run if we are pointed at a real DB.
const url = process.env.DATABASE_URL ?? "";
if (!url.endsWith("test.db")) {
  throw new Error(
    `Tests must use the test database, but DATABASE_URL is "${url}".`
  );
}
// Tests must never reach the real GitHub API (vitest.config.mts turns the sync off;
// individual tests turn it on only together with a mocked fetch).
if (process.env.GITHUB_SYNC_ENABLED === "true" || process.env.GITHUB_TOKEN) {
  throw new Error("Tests must run with GitHub sync disabled (GITHUB_SYNC_ENABLED / GITHUB_TOKEN set).");
}
