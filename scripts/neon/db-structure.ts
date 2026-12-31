/**
 * Compares the structure of a live PostgreSQL database with the structure the
 * PostgreSQL migrations create. Pure functions (no database access): the
 * live structure is read by scripts/neon/inspect-db.ts in a READ ONLY
 * transaction, and the expected one is parsed from migration.sql.
 */

export type ColumnInfo = { table: string; name: string; type: string; nullable: boolean; default: string | null };
export type IndexInfo = { name: string; table: string; unique: boolean; columns: string[] };
export type ForeignKeyInfo = {
  name: string;
  table: string;
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete: string;
  onUpdate: string;
};
export type DbStructure = {
  tables: string[];
  columns: ColumnInfo[];
  enums: Record<string, string[]>;
  /** Includes primary-key indexes (<Table>_pkey). */
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
};

/** Precedes the JSON line printed by scripts/neon/inspect-db.ts. */
export const JSON_MARKER = "@@DB_STRUCTURE_JSON@@";

/** Prisma's own bookkeeping table; checked separately, not part of the app schema. */
export const PRISMA_MIGRATIONS_TABLE = "_prisma_migrations";

const SQL_TYPES: Record<string, string> = {
  TEXT: "text",
  INTEGER: "integer",
  BIGINT: "bigint",
  BOOLEAN: "boolean",
  "DOUBLE PRECISION": "double precision",
  JSONB: "jsonb",
  "TIMESTAMP(3)": "timestamp(3) without time zone",
  "DECIMAL(65,30)": "numeric(65,30)",
};

/** Migration SQL type -> PostgreSQL's format_type() spelling. Enum names stay quoted ("Role"). */
export function normalizeType(sqlType: string): string {
  const trimmed = sqlType.trim();
  const isArray = trimmed.endsWith("[]");
  const base = isArray ? trimmed.slice(0, -2) : trimmed;
  const mapped = SQL_TYPES[base.toUpperCase()] ?? base;
  return isArray ? `${mapped}[]` : mapped;
}

/** `'OPEN'::"PullRequestStatus"` -> `'OPEN'`; other defaults unchanged. */
export function normalizeDefault(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value.trim().replace(/::("[^"]+"|[\w ]+(\(\d+\))?)(\[\])?$/, "");
}

const PG_ACTIONS: Record<string, string> = { a: "NO ACTION", r: "RESTRICT", c: "CASCADE", n: "SET NULL", d: "SET DEFAULT" };
/** pg_constraint.confdeltype / confupdtype letter -> SQL words. */
export function foreignKeyAction(code: string): string {
  return PG_ACTIONS[code] ?? code;
}

const unquoteList = (list: string) =>
  list
    .split(",")
    .map((part) => part.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);

/** Parses the structure a Prisma-generated PostgreSQL migration.sql creates. */
export function expectedFromMigrationSql(sql: string): DbStructure {
  const text = sql.replace(/\r\n/g, "\n");
  const structure: DbStructure = { tables: [], columns: [], enums: {}, indexes: [], foreignKeys: [] };

  for (const m of text.matchAll(/CREATE TYPE "(\w+)" AS ENUM \(([^)]*)\);/g)) {
    structure.enums[m[1]] = m[2].split(",").map((v) => v.trim().replace(/^'|'$/g, ""));
  }

  for (const m of text.matchAll(/CREATE TABLE "(\w+)" \(\n([\s\S]*?)\n\);/g)) {
    const table = m[1];
    structure.tables.push(table);
    for (const rawLine of m[2].split("\n")) {
      const line = rawLine.trim().replace(/,$/, "");
      const pk = line.match(/^CONSTRAINT "(\w+)" PRIMARY KEY \(([^)]*)\)$/);
      if (pk) {
        structure.indexes.push({ name: pk[1], table, unique: true, columns: unquoteList(pk[2]) });
        continue;
      }
      const col = line.match(/^"(\w+)" (.+)$/);
      if (!col) continue;
      let rest = col[2];
      let defaultValue: string | null = null;
      const def = rest.match(/ DEFAULT (.+)$/);
      if (def) {
        defaultValue = def[1];
        rest = rest.slice(0, def.index);
      }
      const notNull = / NOT NULL$/.test(rest);
      if (notNull) rest = rest.replace(/ NOT NULL$/, "");
      structure.columns.push({ table, name: col[1], type: normalizeType(rest), nullable: !notNull, default: defaultValue });
    }
  }

  for (const m of text.matchAll(/CREATE (UNIQUE )?INDEX "(\w+)" ON "(\w+)"\(([^)]*)\);/g)) {
    structure.indexes.push({ name: m[2], table: m[3], unique: Boolean(m[1]), columns: unquoteList(m[4]) });
  }

  for (const m of text.matchAll(
    /ALTER TABLE "(\w+)" ADD CONSTRAINT "(\w+)" FOREIGN KEY \(([^)]*)\) REFERENCES "(\w+)"\(([^)]*)\) ON DELETE (NO ACTION|RESTRICT|CASCADE|SET NULL|SET DEFAULT) ON UPDATE (NO ACTION|RESTRICT|CASCADE|SET NULL|SET DEFAULT);/g
  )) {
    structure.foreignKeys.push({
      table: m[1],
      name: m[2],
      columns: unquoteList(m[3]),
      refTable: m[4],
      refColumns: unquoteList(m[5]),
      onDelete: m[6],
      onUpdate: m[7],
    });
  }
  return structure;
}

/** Every difference between the expected and the live structure (empty = identical). */
export function compareStructures(expected: DbStructure, actual: DbStructure): string[] {
  const diffs: string[] = [];
  const appTables = (t: string) => t !== PRISMA_MIGRATIONS_TABLE;

  const compareSets = <T>(label: string, exp: Map<string, T>, act: Map<string, T>, same: (a: T, b: T) => string[]) => {
    for (const [key, value] of exp) {
      const other = act.get(key);
      if (other === undefined) diffs.push(`${label} missing in database: ${key}`);
      else for (const d of same(value, other)) diffs.push(`${label} ${key}: ${d}`);
    }
    for (const key of act.keys()) if (!exp.has(key)) diffs.push(`${label} not in migrations (extra in database): ${key}`);
  };
  const field = (name: string, a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b) ? [] : [`${name} expected ${JSON.stringify(a)}, found ${JSON.stringify(b)}`];

  compareSets(
    "Table",
    new Map(expected.tables.map((t) => [t, t])),
    new Map(actual.tables.filter(appTables).map((t) => [t, t])),
    () => []
  );
  compareSets(
    "Column",
    new Map(expected.columns.map((c) => [`${c.table}.${c.name}`, c])),
    new Map(actual.columns.filter((c) => appTables(c.table)).map((c) => [`${c.table}.${c.name}`, c])),
    (e, a) => [
      ...field("type", e.type, a.type),
      ...field("nullable", e.nullable, a.nullable),
      ...field("default", normalizeDefault(e.default), normalizeDefault(a.default)),
    ]
  );
  compareSets(
    "Enum",
    new Map(Object.entries(expected.enums)),
    new Map(Object.entries(actual.enums)),
    (e, a) => field("values", e, a)
  );
  compareSets(
    "Index",
    new Map(expected.indexes.map((i) => [i.name, i])),
    new Map(actual.indexes.filter((i) => appTables(i.table)).map((i) => [i.name, i])),
    (e, a) => [...field("table", e.table, a.table), ...field("unique", e.unique, a.unique), ...field("columns", e.columns, a.columns)]
  );
  compareSets(
    "Foreign key",
    new Map(expected.foreignKeys.map((f) => [f.name, f])),
    new Map(actual.foreignKeys.filter((f) => appTables(f.table)).map((f) => [f.name, f])),
    (e, a) => [
      ...field("table", e.table, a.table),
      ...field("columns", e.columns, a.columns),
      ...field("references", `${e.refTable}(${e.refColumns})`, `${a.refTable}(${a.refColumns})`),
      ...field("ON DELETE", e.onDelete, a.onDelete),
      ...field("ON UPDATE", e.onUpdate, a.onUpdate),
    ]
  );
  return diffs;
}
