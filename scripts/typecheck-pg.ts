/**
 * Type-checks the whole app against the PostgreSQL Prisma client (production),
 * then ALWAYS rebuilds the SQLite Prisma client (local development), even when
 * the type check fails or is interrupted with Ctrl+C.
 *
 *   npm run typecheck:pg
 *
 * Why: Prisma generates ONE client at a time, and its types differ slightly per
 * database (e.g. `mode: "insensitive"` exists only for PostgreSQL). The normal
 * `npx tsc --noEmit` checks the SQLite client; this checks the other one.
 *
 * Stop `npm run dev` first: on Windows the running server locks the Prisma
 * engine file, and `prisma generate` cannot replace it.
 * No database connection is made.
 */
import { runNpx, withPostgresClient } from "./lib/prisma-client";

withPostgresClient(() => {
  const code = runNpx("Type-check against the PostgreSQL client", ["tsc", "--noEmit"]);
  console.log(code === 0 ? "\nPostgreSQL type check passed." : "\nPostgreSQL type check FAILED (see above).");
  return code;
}).then((code) => process.exit(code));
