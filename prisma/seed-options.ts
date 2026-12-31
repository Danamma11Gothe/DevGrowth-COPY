import { databaseProvider } from "../src/lib/db-provider";

/**
 * Decides whether `prisma/seed.ts` inserts the demo users, projects, pull
 * requests, review comments and learning resources.
 *
 *   SEED_DEMO_DATA unset   -> SQLite: yes (unchanged local behaviour)
 *                             PostgreSQL: no (production gets only the
 *                             categories and the first admin)
 *   SEED_DEMO_DATA="true"  -> yes, but on PostgreSQL only when NEON_BRANCH is
 *                             "test" or "preview" (never production, and never
 *                             when the branch is unknown)
 *   SEED_DEMO_DATA="false" -> no
 *
 * Throws (before anything is written) for any other value or a forbidden
 * combination, so a typo can never put demo data into production.
 */
export const DEMO_DATA_BRANCHES = ["test", "preview"] as const;

export function shouldSeedDemoData(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.SEED_DEMO_DATA?.trim().toLowerCase();
  if (raw && raw !== "true" && raw !== "false") {
    throw new Error(`SEED_DEMO_DATA must be "true" or "false" (got "${env.SEED_DEMO_DATA}").`);
  }

  const onPostgres = databaseProvider(env.DATABASE_URL) === "postgresql";
  const demo = raw ? raw === "true" : !onPostgres;
  if (!demo) return false;

  const branch = env.NEON_BRANCH?.trim();
  if (branch === "production") {
    throw new Error("Demo data is never seeded into production (NEON_BRANCH=production).");
  }
  if (onPostgres && !(DEMO_DATA_BRANCHES as readonly string[]).includes(branch ?? "")) {
    throw new Error(
      `Demo data on PostgreSQL needs NEON_BRANCH set to ${DEMO_DATA_BRANCHES.join(" or ")} ` +
        `(got ${branch ? `"${branch}"` : "nothing"}). Production gets only categories and the first admin.`
    );
  }
  return true;
}
