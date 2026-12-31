/**
 * Which database the app talks to, read from DATABASE_URL:
 *   local development  file:./dev.db          -> "sqlite"
 *   production (Neon)  postgresql://...        -> "postgresql"
 *
 * Only for the few places where SQLite and PostgreSQL behave differently.
 */
export type DatabaseProvider = "sqlite" | "postgresql";

export function databaseProvider(url: string | undefined = process.env.DATABASE_URL): DatabaseProvider {
  return /^postgres(ql)?:\/\//i.test(url?.trim() ?? "") ? "postgresql" : "sqlite";
}

/**
 * A case-insensitive "contains" text filter for Prisma, on both databases.
 *
 * - SQLite: `contains` becomes LIKE, which already ignores case (for A-Z), so
 *   the filter is exactly what the app always used.
 * - PostgreSQL: `contains` is case-sensitive, so `mode: "insensitive"` is
 *   added (ILIKE). Prisma only knows `mode` for PostgreSQL, which is why it
 *   is not in the declared type: the same code compiles for both clients.
 */
export function containsText(
  value: string,
  provider: DatabaseProvider = databaseProvider()
): { contains: string } {
  return provider === "postgresql"
    ? ({ contains: value, mode: "insensitive" } as { contains: string })
    : { contains: value };
}
