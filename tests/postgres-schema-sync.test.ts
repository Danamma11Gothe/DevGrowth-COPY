import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPostgresSchema, POSTGRES_SCHEMA_PATH, SQLITE_SCHEMA_PATH } from "../scripts/postgres-schema";

/**
 * Local development uses SQLite (prisma/schema.prisma + prisma/migrations);
 * production uses Neon PostgreSQL (prisma/postgres/schema.prisma +
 * prisma/postgres/migrations). These tests keep the two in step, offline:
 * no database connection is made.
 */
const ROOT = path.resolve(__dirname, "..");
const PG_MIGRATIONS = path.join(ROOT, "prisma", "postgres", "migrations");
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

describe("PostgreSQL schema", () => {
  it("is in sync with prisma/schema.prisma (run `npm run db:pg:sync` if this fails)", () => {
    expect(read(POSTGRES_SCHEMA_PATH)).toBe(buildPostgresSchema(read(SQLITE_SCHEMA_PATH)));
  });

  it("differs from the SQLite schema only in its datasource (and header)", () => {
    const withoutDatasource = (schema: string) =>
      schema
        .replace(/datasource\s+db\s*\{[^}]*\}/, "")
        .replace(/^\/\/ (GENERATED|Source|Regenerate|Production|  DATABASE_URL|  DIRECT_URL).*\n|^\/\/\n/gm, "")
        .trim();
    expect(withoutDatasource(read(POSTGRES_SCHEMA_PATH))).toBe(withoutDatasource(read(SQLITE_SCHEMA_PATH)));
    expect(read(POSTGRES_SCHEMA_PATH)).toMatch(/provider\s+=\s+"postgresql"/);
    expect(read(POSTGRES_SCHEMA_PATH)).toMatch(/directUrl\s+=\s+env\("DIRECT_URL"\)/);
    expect(read(SQLITE_SCHEMA_PATH)).toMatch(/provider\s+=\s+"sqlite"/);
  });

  it("refuses a source that is not the single SQLite datasource", () => {
    expect(() => buildPostgresSchema('datasource db {\n  provider = "postgresql"\n}\n')).toThrow(/sqlite/);
    expect(() => buildPostgresSchema("model A {\n  id String @id\n}\n")).toThrow(/exactly one/);
  });

  it("each schema keeps its own migration provider", () => {
    expect(read(path.join(ROOT, "prisma", "migrations", "migration_lock.toml"))).toMatch(/provider = "sqlite"/);
    expect(read(path.join(PG_MIGRATIONS, "migration_lock.toml"))).toMatch(/provider = "postgresql"/);
  });
});

describe("PostgreSQL migrations", () => {
  const migrationSql = readdirSync(PG_MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => read(path.join(PG_MIGRATIONS, name, "migration.sql")))
    .join("\n");

  // What the schema needs, as PostgreSQL DDL, generated offline (no database).
  const expectedDdl = execFileSync(
    process.platform === "win32" ? "npx.cmd" : "npx",
    // relative path: on Windows the shell would split an absolute path with spaces
    ["prisma", "migrate", "diff", "--from-empty", "--to-schema-datamodel", "prisma/postgres/schema.prisma", "--script"],
    { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], shell: process.platform === "win32" }
  ).replace(/\r\n/g, "\n");

  const tables = [...expectedDdl.matchAll(/CREATE TABLE "(\w+)" \(\n([\s\S]*?)\n\);/g)].map(([, table, body]) => ({
    table: table!,
    columns: [...body!.matchAll(/^\s+"(\w+)" /gm)].map((m) => m[1]!),
  }));
  const named = (pattern: RegExp) => [...expectedDdl.matchAll(pattern)].map((m) => m[1]!);

  it("the expected DDL was generated", () => {
    expect(tables.length).toBe(8);
  });

  it("create every table and column of the schema (a new model or field needs a PostgreSQL migration)", () => {
    const missing: string[] = [];
    for (const { table, columns } of tables) {
      const created = migrationSql.match(new RegExp(`CREATE TABLE "${table}" \\(\\n([\\s\\S]*?)\\n\\);`));
      if (!created) {
        missing.push(`table ${table}`);
        continue;
      }
      for (const column of columns) {
        const inCreate = new RegExp(`^\\s+"${column}" `, "m").test(created[1]!);
        const added = new RegExp(`ALTER TABLE "${table}" ADD COLUMN\\s+"${column}"`).test(migrationSql);
        if (!inCreate && !added) missing.push(`${table}.${column}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("create every enum, index and foreign key of the schema", () => {
    const missing = [
      ...named(/CREATE TYPE "(\w+)"/g).filter((name) => !migrationSql.includes(`CREATE TYPE "${name}"`)),
      ...named(/CREATE (?:UNIQUE )?INDEX "(\w+)"/g).filter((name) => !migrationSql.includes(`INDEX "${name}"`)),
      ...named(/CONSTRAINT "(\w+_fkey)"/g).filter((name) => !migrationSql.includes(`CONSTRAINT "${name}"`)),
    ];
    expect(missing).toEqual([]);
  });

  it("never drop tables or reset data", () => {
    expect(migrationSql).not.toMatch(/\bDROP\s+(TABLE|SCHEMA|DATABASE)\b|\bTRUNCATE\b/i);
  });
});
