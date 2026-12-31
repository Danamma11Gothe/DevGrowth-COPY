/**
 * Environment for `npm run dev:neon:test` (scripts/neon-dev.ts): the Next.js
 * dev server connected to the Neon TEST branch. Pure (no I/O), so the rules
 * are unit-tested in tests/neon-dev.test.ts.
 */
import type { NeonConnection } from "./guards";

/** Port and build folder of the Neon test server: never the normal `npm run dev` ones (3000, .next). */
export const NEON_DEV_PORT = 3100;
export const NEON_DEV_DIST_DIR = ".next-neon-test";

/**
 * Variables a child process must never inherit from the shell or from the
 * local .env. They are set to "" (not deleted): Next.js (@next/env) and the
 * Prisma client load a value from .env only when the key is undefined.
 */
export const ISOLATED_ENV_KEYS = [
  "DATABASE_URL",
  "DIRECT_URL",
  "NEON_BRANCH",
  "SEED_ADMIN_NAME",
  "SEED_ADMIN_EMAIL",
  "SEED_ADMIN_PASSWORD",
  "SEED_DEMO_PASSWORD",
  "SEED_DEMO_DATA",
  "GITHUB_TOKEN",
] as const;

export function buildNeonDevEnv(connection: NeonConnection, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (connection.target !== "test" || connection.vars.NEON_BRANCH !== "test") {
    throw new Error("The Neon dev server runs only against the Neon test branch.");
  }
  const env: NodeJS.ProcessEnv = { ...base };
  for (const key of ISOLATED_ENV_KEYS) env[key] = "";
  // If inherited, Next.js would skip loading .env (and AUTH_SECRET) altogether.
  delete env.__NEXT_PROCESSED_ENV;
  return {
    ...env,
    DATABASE_URL: connection.databaseUrl, // pooled: what the running app uses
    DIRECT_URL: connection.directUrl,
    NEON_BRANCH: "test",
    GITHUB_SYNC_ENABLED: "false",
    GITHUB_TOKEN: "",
    NEXT_DIST_DIR: NEON_DEV_DIST_DIR,
    NODE_ENV: "development",
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
    FORCE_COLOR: base.FORCE_COLOR ?? "1", // output is piped (for redaction); keep the colours
  };
}
