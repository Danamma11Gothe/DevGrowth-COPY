/**
 * Keeps prisma/postgres/schema.prisma (production: Neon PostgreSQL) in sync
 * with prisma/schema.prisma (local development: SQLite).
 *
 * prisma/schema.prisma is the ONLY file you edit. The PostgreSQL schema is a
 * generated copy: same generator, models and enums, but a PostgreSQL
 * datasource. Prisma allows one database provider per schema, so production
 * needs its own file (and its own migrations in prisma/postgres/migrations).
 *
 *   npm run db:pg:sync    regenerate prisma/postgres/schema.prisma
 *   npm run db:pg:check   fail (exit 1) if it is out of date (also a unit test)
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const SQLITE_SCHEMA_PATH = path.resolve(__dirname, "..", "prisma", "schema.prisma");
export const POSTGRES_SCHEMA_PATH = path.resolve(__dirname, "..", "prisma", "postgres", "schema.prisma");

const HEADER = `// GENERATED FILE - DO NOT EDIT.
// Source: prisma/schema.prisma (SQLite, local development).
// Regenerate with: npm run db:pg:sync   (check: npm run db:pg:check)
//
// Production database: Neon PostgreSQL.
//   DATABASE_URL  Neon POOLED connection (host contains "-pooler"), used by the app.
//   DIRECT_URL    Neon DIRECT connection, used by Prisma Migrate.
`;

const POSTGRES_DATASOURCE = `datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}`;

const DATASOURCE_BLOCK = /datasource\s+db\s*\{[^}]*\}/g;

/** The PostgreSQL schema for a given SQLite schema source. Pure: easy to test. */
export function buildPostgresSchema(sqliteSchema: string): string {
  const source = sqliteSchema.replace(/\r\n/g, "\n");
  const blocks = source.match(DATASOURCE_BLOCK) ?? [];
  if (blocks.length !== 1) {
    throw new Error(`Expected exactly one "datasource db { ... }" block, found ${blocks.length}.`);
  }
  if (!/provider\s*=\s*"sqlite"/.test(blocks[0]!)) {
    throw new Error('prisma/schema.prisma must keep provider = "sqlite" (local development).');
  }
  const body = source.replace(DATASOURCE_BLOCK, POSTGRES_DATASOURCE);
  return `${HEADER}\n${body.trimEnd()}\n`;
}

function main(): void {
  const expected = buildPostgresSchema(readFileSync(SQLITE_SCHEMA_PATH, "utf8"));
  const relative = path.relative(process.cwd(), POSTGRES_SCHEMA_PATH);

  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(POSTGRES_SCHEMA_PATH, "utf8").replace(/\r\n/g, "\n");
    } catch {
      // missing file -> out of date
    }
    if (current !== expected) {
      console.error(`${relative} is out of date with prisma/schema.prisma. Run: npm run db:pg:sync`);
      process.exit(1);
    }
    console.log(`${relative} is in sync with prisma/schema.prisma.`);
    return;
  }

  writeFileSync(POSTGRES_SCHEMA_PATH, expected);
  console.log(`Wrote ${relative}.`);
}

// Run only as a script (tsx scripts/postgres-schema.ts), not when imported by tests.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main();
}
