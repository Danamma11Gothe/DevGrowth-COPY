/**
 * Neon PostgreSQL helper (production and test branches). Local development
 * keeps using SQLite from .env; nothing here touches prisma/dev.db.
 *
 *   npm run neon:check   -- --target test|production
 *       Read-only: connects with the pooled and the direct string
 *       (`SELECT 1`) and shows which migrations are applied / pending.
 *
 *   npm run neon:migrate -- --target test|production [--confirm-production]
 *       Applies PENDING migrations from prisma/postgres/migrations with
 *       `prisma migrate deploy` (never `migrate dev`, `migrate reset` or
 *       `db push`). Refuses migrations that drop or delete data.
 *
 *   npm run neon:verify  -- --target test|production
 *       Read-only: compares the live database with prisma/postgres
 *       (tables, columns, enums, indexes, foreign keys, applied migrations)
 *       inside a READ ONLY transaction, then switches the client back to SQLite.
 *
 *   npm run neon:seed    -- --target test|production [--confirm-production]
 *       Runs prisma/seed.ts (idempotent upserts) with the PostgreSQL client,
 *       then always switches the Prisma client back to SQLite. Production
 *       gets only the categories and the first admin (no demo data).
 *
 * Connection strings come only from the git-ignored .env.neon.<target> file
 * and are passed to child processes through environment variables, never on
 * the command line. Output is redacted: no passwords or full connection
 * strings are printed. See scripts/neon/guards.ts for every check.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { generatedClientProvider, isWindows, ROOT, withPostgresClient } from "./lib/prisma-client";
import {
  compareStructures,
  expectedFromMigrationSql,
  foreignKeyAction,
  JSON_MARKER,
  type DbStructure,
} from "./neon/db-structure";
import {
  checkReportedMigrations,
  DESTRUCTIVE_SQL,
  isNeonTarget,
  loadNeonTarget,
  maskHost,
  NEON_TARGETS,
  NeonGuardError,
  neonEnvFileName,
  redact,
  relabelMigrationsFolder,
  seedPreflightProblems,
  type NeonConnection,
} from "./neon/guards";
import { buildPostgresSchema, POSTGRES_SCHEMA_PATH, SQLITE_SCHEMA_PATH } from "./postgres-schema";

const PG_SCHEMA = "prisma/postgres/schema.prisma";
const PG_MIGRATIONS = path.join(ROOT, "prisma", "postgres", "migrations");
const PG_MIGRATIONS_LABEL = "prisma/postgres/migrations";
const COMMANDS = ["check", "migrate", "verify", "seed"] as const;
type Command = (typeof COMMANDS)[number];

/** Variables a child process must never inherit from the shell or from the local .env. */
const ISOLATED_KEYS = [
  "DATABASE_URL",
  "DIRECT_URL",
  "NEON_BRANCH",
  "SEED_ADMIN_NAME",
  "SEED_ADMIN_EMAIL",
  "SEED_ADMIN_PASSWORD",
  "SEED_DEMO_PASSWORD",
  "SEED_DEMO_DATA",
  "GITHUB_TOKEN",
];

function usage(): never {
  console.error(
    "Usage:\n" +
      "  npm run neon:check   -- --target test|production\n" +
      "  npm run neon:migrate -- --target test|production [--confirm-production]\n" +
      "  npm run neon:verify  -- --target test|production\n" +
      "  npm run neon:seed    -- --target test|production [--confirm-production]"
  );
  process.exit(2);
}

function parseArgs(argv: string[]): { command: Command; target: (typeof NEON_TARGETS)[number]; confirmed: boolean } {
  const [command, ...rest] = argv;
  if (!(COMMANDS as readonly string[]).includes(command)) usage();
  const targetIndex = rest.indexOf("--target");
  const target = targetIndex >= 0 ? rest[targetIndex + 1] : undefined;
  if (!isNeonTarget(target)) usage();
  return { command: command as Command, target, confirmed: rest.includes("--confirm-production") };
}

/**
 * Environment for a child process: the shell's variables minus anything that
 * could point to another database, plus exactly the target's values.
 * Every isolated key is set (empty when unused), because Prisma and the
 * Prisma client load the local .env only for variables that are NOT set.
 */
function childEnv(connection: NeonConnection, overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of ISOLATED_KEYS) env[key] = "";
  return {
    ...env,
    DATABASE_URL: connection.databaseUrl,
    DIRECT_URL: connection.directUrl,
    NEON_BRANCH: connection.target,
    GITHUB_SYNC_ENABLED: "false",
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
    ...overrides,
  };
}

/** Runs `npx <args>` with captured, redacted output. Connection strings never appear in `args`. */
function runQuiet(
  label: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  connection: NeonConnection,
  input?: string
): { code: number; output: string } {
  console.log(`\n> ${label}`);
  const result = spawnSync(isWindows ? "npx.cmd" : "npx", args, {
    cwd: ROOT,
    env,
    input,
    encoding: "utf8",
    shell: isWindows,
  });
  const output = relabelMigrationsFolder(
    redact(`${result.stdout ?? ""}${result.stderr ?? ""}`, connection),
    PG_MIGRATIONS_LABEL
  ).trim();
  if (output) console.log(output.replace(/^/gm, "  "));
  return { code: result.status ?? 1, output };
}

function describe(connection: NeonConnection): void {
  console.log(`Target:        ${connection.target}  (${neonEnvFileName(connection.target)})`);
  console.log(`Pooled host:   ${maskHost(connection.pooled.host)}`);
  console.log(`Direct host:   ${maskHost(connection.direct.host)}`);
  console.log(`Database:      ${connection.pooled.database}   sslmode=${connection.pooled.sslmode}`);
}

function pingBoth(connection: NeonConnection): boolean {
  let ok = true;
  for (const [name, url] of [
    ["pooled (DATABASE_URL)", connection.databaseUrl],
    ["direct (DIRECT_URL)", connection.directUrl],
  ] as const) {
    // Both variables get the same string, so the test uses exactly this one.
    const { code } = runQuiet(
      `Read-only connection test, ${name}: SELECT 1`,
      ["prisma", "db", "execute", "--stdin", "--schema", PG_SCHEMA],
      childEnv(connection, { DATABASE_URL: url, DIRECT_URL: url }),
      connection,
      "SELECT 1;"
    );
    console.log(code === 0 ? `  OK: ${name} connection works.` : `  FAILED: ${name} connection.`);
    ok &&= code === 0;
  }
  return ok;
}

/** Migration folders in prisma/postgres/migrations (the only ones these scripts may apply). */
function postgresMigrationNames(): string[] {
  return readdirSync(PG_MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/**
 * Read-only `prisma migrate status`, cross-checked against
 * prisma/postgres/migrations (count and names). `problems` is non-empty when
 * Prisma looked at anything else.
 */
function migrationStatus(connection: NeonConnection): { code: number; upToDate: boolean; problems: string[] } {
  const expected = postgresMigrationNames();
  console.log(`\nMigrations folder: ${PG_MIGRATIONS_LABEL} (${expected.length}: ${expected.join(", ")})`);
  const { code, output } = runQuiet(
    "Migration status (read-only)",
    ["prisma", "migrate", "status", "--schema", PG_SCHEMA],
    childEnv(connection),
    connection
  );
  const problems = checkReportedMigrations(output, expected);
  for (const problem of problems) console.error(`  WARNING: ${problem}`);
  return { code, upToDate: code === 0 && /up to date/i.test(output), problems };
}

function requireProductionConfirmation(target: string, confirmed: boolean, action: string): void {
  if (target === "production" && !confirmed) {
    throw new NeonGuardError([
      `${action} on PRODUCTION needs the extra flag --confirm-production. Run it on --target test first.`,
    ]);
  }
}

function checkMigrationsAreSafe(): void {
  const problems: string[] = [];
  const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  if (!/^\s*provider\s*=\s*"postgresql"\s*$/m.test(read(path.join(PG_MIGRATIONS, "migration_lock.toml")))) {
    problems.push(`${PG_MIGRATIONS_LABEL}/migration_lock.toml must say provider = "postgresql".`);
  }
  if (read(POSTGRES_SCHEMA_PATH) !== buildPostgresSchema(read(SQLITE_SCHEMA_PATH))) {
    problems.push("prisma/postgres/schema.prisma is out of date. Run `npm run db:pg:sync` and add a migration.");
  }
  for (const dir of readdirSync(PG_MIGRATIONS, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const sql = read(path.join(PG_MIGRATIONS, dir.name, "migration.sql")).replace(/--.*$/gm, "");
    if (DESTRUCTIVE_SQL.test(sql)) {
      problems.push(`Migration ${dir.name} drops or deletes data; review it by hand instead of using this script.`);
    }
  }
  if (problems.length) throw new NeonGuardError(problems);
}

type LiveDatabase = DbStructure & {
  readOnly: string;
  server: { database: string; version: string };
  migrations: { name: string; checksum: string; finishedAt: string | null; rolledBackAt: string | null; appliedSteps: number; hasLogs: boolean }[];
  rowCounts: Record<string, number>;
};

/** Runs scripts/neon/inspect-db.ts (READ ONLY transaction) with the direct connection; returns its JSON. */
function inspectLiveDatabase(connection: NeonConnection): LiveDatabase | null {
  console.log("\n> Read the database structure (READ ONLY transaction, catalog SELECTs only)");
  const result = spawnSync(isWindows ? "npx.cmd" : "npx", ["tsx", "scripts/neon/inspect-db.ts"], {
    cwd: ROOT,
    env: childEnv(connection, { DATABASE_URL: connection.directUrl, DIRECT_URL: connection.directUrl }),
    encoding: "utf8",
    shell: isWindows,
    maxBuffer: 16 * 1024 * 1024,
  });
  const stdout = result.stdout ?? "";
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith(JSON_MARKER));
  if (result.status !== 0 || !line) {
    console.error(redact(`${stdout}${result.stderr ?? ""}`, connection).trim().replace(/^/gm, "  "));
    return null;
  }
  const live = JSON.parse(line.slice(JSON_MARKER.length)) as LiveDatabase;
  live.foreignKeys = live.foreignKeys.map((fk) => ({ ...fk, onDelete: foreignKeyAction(fk.onDelete), onUpdate: foreignKeyAction(fk.onUpdate) }));
  return live;
}

function printStructure(live: LiveDatabase): void {
  console.log(`\nDatabase "${live.server.database}", PostgreSQL ${live.server.version}, transaction_read_only=${live.readOnly}`);
  console.log(`\nTables (${live.tables.length}): ${live.tables.join(", ")}`);
  console.log("\nColumns:");
  for (const table of live.tables) {
    console.log(`  ${table}`);
    for (const c of live.columns.filter((col) => col.table === table)) {
      const extra = [c.nullable ? "" : "NOT NULL", c.default ? `DEFAULT ${c.default}` : ""].filter(Boolean).join(" ");
      console.log(`    ${c.name.padEnd(22)} ${c.type}${extra ? "  " + extra : ""}`);
    }
  }
  console.log(`\nEnum types (${Object.keys(live.enums).length}):`);
  for (const [name, values] of Object.entries(live.enums)) console.log(`  ${name}: ${values.join(", ")}`);
  console.log(`\nIndexes (${live.indexes.length}, including primary keys):`);
  for (const i of live.indexes) console.log(`  ${i.name}  ON ${i.table}(${i.columns.join(", ")})${i.unique ? "  UNIQUE" : ""}`);
  console.log(`\nForeign keys (${live.foreignKeys.length}):`);
  for (const f of live.foreignKeys) {
    console.log(`  ${f.name}: ${f.table}(${f.columns.join(", ")}) -> ${f.refTable}(${f.refColumns.join(", ")})  ON DELETE ${f.onDelete}  ON UPDATE ${f.onUpdate}`);
  }
  console.log("\nRow counts:");
  for (const [table, n] of Object.entries(live.rowCounts)) console.log(`  ${table.padEnd(18)} ${n}`);
}

/** Checks _prisma_migrations against prisma/postgres/migrations (names, checksums, finished, not rolled back). */
function checkAppliedMigrations(live: LiveDatabase): string[] {
  const problems: string[] = [];
  const expected = postgresMigrationNames();
  console.log("\nApplied migrations (_prisma_migrations):");
  for (const m of live.migrations) {
    const file = path.join(PG_MIGRATIONS, m.name, "migration.sql");
    let localChecksum = "(no local folder)";
    try {
      localChecksum = createHash("sha256").update(readFileSync(file)).digest("hex");
    } catch {
      problems.push(`Applied migration ${m.name} is not in ${PG_MIGRATIONS_LABEL}.`);
    }
    const checksumOk = localChecksum === m.checksum;
    console.log(
      `  ${m.name}  finished=${m.finishedAt ?? "NO"}  rolled_back=${m.rolledBackAt ?? "no"}  steps=${m.appliedSteps}  ` +
        `checksum ${checksumOk ? "matches" : "DIFFERS from"} local migration.sql`
    );
    if (!m.finishedAt) problems.push(`Migration ${m.name} did not finish.`);
    if (m.rolledBackAt) problems.push(`Migration ${m.name} was rolled back.`);
    if (!checksumOk && localChecksum !== "(no local folder)") problems.push(`Migration ${m.name}: checksum differs from the local file.`);
  }
  const applied = live.migrations.filter((m) => m.finishedAt && !m.rolledBackAt).map((m) => m.name);
  for (const name of expected) if (!applied.includes(name)) problems.push(`Migration ${name} is not applied.`);
  return problems;
}

async function verify(connection: NeonConnection): Promise<number> {
  const problems: string[] = [];

  // 1. Prisma's own view: status (read-only) and a schema diff (introspection only).
  const status = migrationStatus(connection);
  problems.push(...status.problems);
  if (!status.upToDate) problems.push("prisma migrate status does not report the database as up to date.");
  const diff = runQuiet(
    "Schema diff, database vs prisma/postgres/schema.prisma (introspection only)",
    ["prisma", "migrate", "diff", "--from-schema-datasource", PG_SCHEMA, "--to-schema-datamodel", PG_SCHEMA, "--exit-code"],
    childEnv(connection, { DATABASE_URL: connection.directUrl, DIRECT_URL: connection.directUrl }),
    connection
  );
  if (diff.code === 0) console.log("  OK: Prisma reports no difference.");
  else problems.push(diff.code === 2 ? "prisma migrate diff found differences (see above)." : "prisma migrate diff failed (see above).");

  // 2. Catalog listing, compared item by item with the migration SQL.
  const code = await withPostgresClient(() => {
    const live = inspectLiveDatabase(connection);
    if (!live) {
      problems.push("Could not read the database structure.");
      return 1;
    }
    if (live.readOnly !== "on") problems.push("The inspection transaction was not read-only.");
    printStructure(live);
    const expected = postgresMigrationNames()
      .map((name) => expectedFromMigrationSql(readFileSync(path.join(PG_MIGRATIONS, name, "migration.sql"), "utf8")))
      .reduce<DbStructure>(
        (all, s) => ({
          tables: [...all.tables, ...s.tables],
          columns: [...all.columns, ...s.columns],
          enums: { ...all.enums, ...s.enums },
          indexes: [...all.indexes, ...s.indexes],
          foreignKeys: [...all.foreignKeys, ...s.foreignKeys],
        }),
        { tables: [], columns: [], enums: {}, indexes: [], foreignKeys: [] }
      );
    const differences = compareStructures(expected, live);
    console.log(
      `\nComparison with ${PG_MIGRATIONS_LABEL}: expected ${expected.tables.length} tables, ${expected.columns.length} columns, ` +
        `${Object.keys(expected.enums).length} enums, ${expected.indexes.length} indexes, ${expected.foreignKeys.length} foreign keys.`
    );
    console.log(differences.length ? differences.map((d) => `  DIFFERENCE: ${d}`).join("\n") : "  OK: no differences.");
    problems.push(...differences, ...checkAppliedMigrations(live));
    return 0;
  });

  // 3. Local development must be back on SQLite.
  const provider = generatedClientProvider();
  console.log(`\nLocal Prisma client: ${provider}`);
  if (provider !== "sqlite") problems.push(`The local Prisma client is "${provider}", not "sqlite".`);

  console.log(problems.length ? `\nVERIFY FAILED:\n${problems.map((p) => `  - ${p}`).join("\n")}` : "\nVERIFY PASSED. Nothing was written.");
  return problems.length || code ? 1 : 0;
}

async function main(): Promise<number> {
  const { command, target, confirmed } = parseArgs(process.argv.slice(2));
  const connection = loadNeonTarget(target, { root: ROOT });
  console.log(`\nNeon ${command}`);
  describe(connection);

  if (command === "check") {
    const reachable = pingBoth(connection);
    if (!reachable) return 1;
    migrationStatus(connection); // pending migrations are reported, not an error
    console.log("\nConnection check finished. Nothing was written.");
    return 0;
  }

  if (command === "verify") return verify(connection);

  if (command === "migrate") {
    requireProductionConfirmation(target, confirmed, "Migrating");
    checkMigrationsAreSafe();
    // Read-only first: Prisma must see exactly prisma/postgres/migrations.
    const before = migrationStatus(connection);
    if (before.problems.length) throw new NeonGuardError(before.problems);
    const { code } = runQuiet(
      "Apply pending migrations: prisma migrate deploy",
      ["prisma", "migrate", "deploy", "--schema", PG_SCHEMA],
      childEnv(connection),
      connection
    );
    if (code !== 0) return code;
    return migrationStatus(connection).upToDate ? 0 : 1;
  }

  // seed
  requireProductionConfirmation(target, confirmed, "Seeding");
  // Pre-flight, offline: refuse before the first connection (migrate status below).
  const preflight = seedPreflightProblems(target, connection.vars);
  if (preflight.length) throw new NeonGuardError(preflight);
  const { SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD } = connection.vars;

  const status = migrationStatus(connection);
  if (status.problems.length) throw new NeonGuardError(status.problems);
  if (!status.upToDate) {
    throw new NeonGuardError([`The ${target} database is not migrated. Run neon:migrate first.`]);
  }

  return withPostgresClient(() => {
    const { code } = runQuiet(
      "Seed (idempotent upserts): prisma/seed.ts",
      ["tsx", "prisma/seed.ts"],
      childEnv(connection, {
        SEED_ADMIN_NAME,
        SEED_ADMIN_EMAIL,
        SEED_ADMIN_PASSWORD,
        // Production: always off. Test: only when the test file says "true".
        SEED_DEMO_DATA: target === "production" ? "false" : connection.vars.SEED_DEMO_DATA || "false",
        SEED_DEMO_PASSWORD: target === "production" ? "" : connection.vars.SEED_DEMO_PASSWORD || "",
      }),
      connection
    );
    return code;
  });
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`\n${error instanceof NeonGuardError ? error.message : redact(String(error))}`);
    process.exit(1);
  });
