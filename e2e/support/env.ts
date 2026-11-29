import path from "node:path";

/**
 * Settings shared by playwright.config.ts, the e2e database script and the specs.
 *
 * The end-to-end tests use their OWN database and port:
 *   - prisma/e2e.db (never dev.db, never test.db)
 *   - http://localhost:3200 (a production build: `next build` + `next start`)
 */
export const E2E_DATABASE_URL = "file:./e2e.db"; // relative to prisma/schema.prisma
export const E2E_DB_FILE = path.resolve(__dirname, "..", "..", "prisma", "e2e.db");
export const E2E_PORT = 3200; // also in the "e2e:server" npm script
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

/**
 * The guard: stop immediately unless DATABASE_URL is exactly the e2e database.
 * Called before anything opens, deletes or seeds a database.
 */
export function assertE2eDatabase(): void {
  const url = process.env.DATABASE_URL;
  if (url !== E2E_DATABASE_URL) {
    throw new Error(
      `Refusing to run: end-to-end tests must use ${E2E_DATABASE_URL}, but DATABASE_URL is "${url ?? "(not set)"}".`
    );
  }
  if (path.basename(E2E_DB_FILE) !== "e2e.db") {
    throw new Error("Refusing to run: the e2e database file must be prisma/e2e.db.");
  }
}

/** The password of every seeded e2e user. Comes from the environment, never from code. */
export function e2ePassword(): string {
  const password = process.env.E2E_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("E2E_PASSWORD is not set (playwright.config.ts generates one, or set it yourself; at least 8 characters).");
  }
  return password;
}
