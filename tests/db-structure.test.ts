import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareStructures,
  expectedFromMigrationSql,
  foreignKeyAction,
  normalizeDefault,
  normalizeType,
  type DbStructure,
} from "../scripts/neon/db-structure";

/**
 * The comparison behind `npm run neon:verify` (live database vs migrations).
 * Offline: the "live" structures here are built in memory, in the exact
 * shape PostgreSQL's catalogs return them.
 */
const SQL = readFileSync(
  path.resolve(__dirname, "..", "prisma", "postgres", "migrations", "20261230120000_init", "migration.sql"),
  "utf8"
);
const expected = expectedFromMigrationSql(SQL);

/** What the catalogs report for a database created by this migration. */
function asLiveDatabase(structure: DbStructure): DbStructure {
  const live = structuredClone(structure);
  live.tables.push("_prisma_migrations");
  live.columns = live.columns.map((c) => ({
    ...c,
    // PostgreSQL adds the enum cast to enum defaults: 'OPEN'::"PullRequestStatus"
    default: c.default && c.type.startsWith('"') && c.default.startsWith("'") ? `${c.default}::${c.type}` : c.default,
  }));
  live.columns.push({ table: "_prisma_migrations", name: "id", type: "character varying(36)", nullable: false, default: null });
  live.indexes.push({ name: "_prisma_migrations_pkey", table: "_prisma_migrations", unique: true, columns: ["id"] });
  return live;
}

describe("expectedFromMigrationSql (the real init migration)", () => {
  it("finds every table, enum, index, primary key and foreign key", () => {
    expect(expected.tables).toHaveLength(8);
    expect(Object.keys(expected.enums)).toHaveLength(7);
    expect(expected.indexes.filter((i) => i.name.endsWith("_pkey"))).toHaveLength(8);
    expect(expected.indexes.filter((i) => !i.name.endsWith("_pkey"))).toHaveLength(18);
    expect(expected.foreignKeys).toHaveLength(12);
    expect(expected.columns.length).toBe((SQL.match(/^\s+"\w+" /gm) ?? []).length);
  });

  it("reads column types, nullability and defaults", () => {
    const col = (table: string, name: string) => expected.columns.find((c) => c.table === table && c.name === name);
    expect(col("User", "role")).toEqual({ table: "User", name: "role", type: '"Role"', nullable: false, default: "'DEVELOPER'" });
    expect(col("User", "createdAt")).toMatchObject({ type: "timestamp(3) without time zone", default: "CURRENT_TIMESTAMP" });
    expect(col("PullRequest", "number")).toMatchObject({ type: "integer", nullable: false });
    expect(expected.enums.Role).toEqual(["ADMIN", "DEVELOPER", "REVIEWER"]);
    expect(expected.foreignKeys.find((f) => f.name === "ProjectMember_projectId_fkey")).toMatchObject({
      table: "ProjectMember",
      refTable: "Project",
      columns: ["projectId"],
      refColumns: ["id"],
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    });
  });
});

describe("compareStructures", () => {
  it("reports no differences for a database created by the migration (ignores _prisma_migrations)", () => {
    expect(compareStructures(expected, asLiveDatabase(expected))).toEqual([]);
  });

  it("reports missing, extra and changed items", () => {
    const live = asLiveDatabase(expected);
    live.tables = live.tables.filter((t) => t !== "Project");
    live.columns = live.columns.map((c) => (c.table === "User" && c.name === "email" ? { ...c, nullable: true } : c));
    live.columns.push({ table: "User", name: "nickname", type: "text", nullable: true, default: null });
    live.enums.Role = ["ADMIN", "DEVELOPER"];
    live.indexes = live.indexes.filter((i) => i.name !== "User_email_key");
    live.foreignKeys = live.foreignKeys.map((f) =>
      f.name === "ProjectMember_projectId_fkey" ? { ...f, onDelete: "RESTRICT" } : f
    );

    const diffs = compareStructures(expected, live).join("\n");
    expect(diffs).toMatch(/Table missing in database: Project/);
    expect(diffs).toMatch(/Column User\.email: nullable expected false, found true/);
    expect(diffs).toMatch(/Column not in migrations \(extra in database\): User\.nickname/);
    expect(diffs).toMatch(/Enum Role: values/);
    expect(diffs).toMatch(/Index missing in database: User_email_key/);
    expect(diffs).toMatch(/Foreign key ProjectMember_projectId_fkey: ON DELETE expected "CASCADE", found "RESTRICT"/);
  });
});

describe("normalisation helpers", () => {
  it("maps migration types to PostgreSQL's spelling", () => {
    expect(normalizeType("TEXT")).toBe("text");
    expect(normalizeType("TIMESTAMP(3)")).toBe("timestamp(3) without time zone");
    expect(normalizeType("TEXT[]")).toBe("text[]");
    expect(normalizeType('"Severity"')).toBe('"Severity"');
  });

  it("strips the cast PostgreSQL adds to defaults", () => {
    expect(normalizeDefault(`'OPEN'::"PullRequestStatus"`)).toBe("'OPEN'");
    expect(normalizeDefault("'x'::text")).toBe("'x'");
    expect(normalizeDefault("CURRENT_TIMESTAMP")).toBe("CURRENT_TIMESTAMP");
    expect(normalizeDefault(null)).toBeNull();
  });

  it("decodes pg_constraint action letters", () => {
    expect(["a", "r", "c", "n", "d"].map(foreignKeyAction)).toEqual([
      "NO ACTION",
      "RESTRICT",
      "CASCADE",
      "SET NULL",
      "SET DEFAULT",
    ]);
  });
});

describe("the inspector is read-only", () => {
  const source = readFileSync(path.resolve(__dirname, "..", "scripts", "neon", "inspect-db.ts"), "utf8");

  it("sets the transaction READ ONLY and checks it before any query", () => {
    const setRo = source.indexOf('"SET TRANSACTION READ ONLY"');
    const check = source.indexOf("transaction_read_only");
    const firstSelect = source.indexOf("current_database()");
    expect(setRo).toBeGreaterThan(-1);
    expect(setRo).toBeLessThan(check);
    expect(check).toBeLessThan(firstSelect);
  });

  it("contains no statement that writes", () => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT)\b/);
    expect(code).not.toMatch(/\.(create|update|upsert|delete)(Many)?\(/);
  });
});
