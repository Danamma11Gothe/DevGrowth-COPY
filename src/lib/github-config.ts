import "server-only";

/**
 * GitHub sync settings, read from the environment on every call (so tests can
 * change them). This is the ONLY place that reads GITHUB_TOKEN: the token must
 * never reach client code, logs, error messages or action results.
 *
 *   GITHUB_SYNC_ENABLED="true"  turns the sync on (anything else = off)
 *   GITHUB_TOKEN                a fine-grained token with "Pull requests: Read and write"
 *
 * Returns null when the sync is off or the token is missing: GitHub is then
 * skipped entirely and pull requests stay NOT_SYNCED.
 */
export type GithubConfig = { token: string };

export function getGithubConfig(): GithubConfig | null {
  if (process.env.GITHUB_SYNC_ENABLED !== "true") return null;
  const token = process.env.GITHUB_TOKEN?.trim();
  return token ? { token } : null;
}
