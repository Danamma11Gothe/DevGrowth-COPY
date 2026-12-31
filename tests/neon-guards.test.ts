import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkReportedMigrations,
  DESTRUCTIVE_SQL,
  inspectNeonUrl,
  loadNeonTarget,
  maskHost,
  NeonGuardError,
  parseEnvFile,
  redact,
  relabelMigrationsFolder,
  seedPreflightProblems,
  validateNeonEnv,
} from "../scripts/neon/guards";

/**
 * Safety checks of the Neon scripts. Fully offline: fake connection strings
 * (built here, so no file contains anything that looks like a credential),
 * temporary folders, and no network.
 */
const ROOT = path.resolve(__dirname, "..");
const PASSWORD = "fake-pw-" + "0123456789";

function neonUrl(endpoint: string, { pooled, ssl = true, db = "neondb" }: { pooled: boolean; ssl?: boolean; db?: string }) {
  const host = `${endpoint}${pooled ? "-pooler" : ""}.us-east-2.aws.neon.tech`;
  return `postgresql://fake_owner:${PASSWORD}@${host}/${db}${ssl ? "?sslmode=require" : ""}`;
}

function branchVars(branch: string, endpoint: string, extra: Record<string, string> = {}) {
  return {
    NEON_BRANCH: branch,
    DATABASE_URL: neonUrl(endpoint, { pooled: true }),
    DIRECT_URL: neonUrl(endpoint, { pooled: false }),
    ...extra,
  };
}

const PROD_EP = "ep-fake-prod-000001";
const TEST_EP = "ep-fake-test-000002";

function problemsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof NeonGuardError) return error.problems;
    throw error;
  }
  return [];
}

describe("parseEnvFile", () => {
  it("reads quoted, unquoted and exported values and skips comments", () => {
    const vars = parseEnvFile(
      ['# comment', 'A="one"', "B='two'", "export C=three # note", "", "  D = \"x#y\"  ", "not a line"].join("\r\n")
    );
    expect(vars).toEqual({ A: "one", B: "two", C: "three", D: "x#y" });
  });
});

describe("inspectNeonUrl", () => {
  it("recognises pooled and direct Neon strings and their shared endpoint id", () => {
    const pooled = inspectNeonUrl("DATABASE_URL", neonUrl(PROD_EP, { pooled: true }));
    const direct = inspectNeonUrl("DIRECT_URL", neonUrl(PROD_EP, { pooled: false }));
    expect(pooled.problems).toEqual([]);
    expect(direct.problems).toEqual([]);
    expect(pooled.info).toMatchObject({ pooled: true, endpointId: PROD_EP, database: "neondb", sslmode: "require" });
    expect(direct.info).toMatchObject({ pooled: false, endpointId: PROD_EP });
  });

  it("rejects placeholders, non-Neon hosts, SQLite and missing TLS", () => {
    expect(inspectNeonUrl("X", "PASTE_MAIN_BRANCH_POOLED_CONNECTION_STRING_HERE").problems[0]).toMatch(/placeholder/);
    expect(inspectNeonUrl("X", "").problems[0]).toMatch(/empty/);
    expect(inspectNeonUrl("X", "file:./dev.db").problems[0]).toMatch(/postgresql:\/\//);
    expect(inspectNeonUrl("X", "postgresql://u:p@localhost:5432/db?sslmode=require").problems.join()).toMatch(/Neon host/);
    expect(inspectNeonUrl("X", neonUrl(PROD_EP, { pooled: true, ssl: false })).problems.join()).toMatch(/sslmode=require/);
  });
});

describe("validateNeonEnv", () => {
  it("accepts a correctly filled file", () => {
    const connection = validateNeonEnv("test", branchVars("test", TEST_EP));
    expect(connection.pooled.endpointId).toBe(TEST_EP);
  });

  it("requires the NEON_BRANCH marker to match the target", () => {
    expect(problemsOf(() => validateNeonEnv("test", branchVars("production", TEST_EP))).join()).toMatch(
      /NEON_BRANCH="test"/
    );
    expect(problemsOf(() => validateNeonEnv("production", branchVars("", PROD_EP))).join()).toMatch(/found nothing/);
  });

  it("catches swapped pooled/direct strings", () => {
    const swapped = {
      NEON_BRANCH: "production",
      DATABASE_URL: neonUrl(PROD_EP, { pooled: false }),
      DIRECT_URL: neonUrl(PROD_EP, { pooled: true }),
    };
    const problems = problemsOf(() => validateNeonEnv("production", swapped)).join("\n");
    expect(problems).toMatch(/DATABASE_URL must be the POOLED/);
    expect(problems).toMatch(/DIRECT_URL must be the DIRECT/);
  });

  it("catches pooled and direct strings from different branches or databases", () => {
    const mixed = { ...branchVars("test", TEST_EP), DIRECT_URL: neonUrl(PROD_EP, { pooled: false }) };
    expect(problemsOf(() => validateNeonEnv("test", mixed)).join()).toMatch(/different Neon branches/);
    const otherDb = { ...branchVars("test", TEST_EP), DIRECT_URL: neonUrl(TEST_EP, { pooled: false, db: "other" }) };
    expect(problemsOf(() => validateNeonEnv("test", otherDb)).join()).toMatch(/different database names/);
  });

  it("never puts the password or connection string into its error messages", () => {
    const bad = { ...branchVars("production", PROD_EP), DIRECT_URL: neonUrl(TEST_EP, { pooled: true }) };
    const message = problemsOf(() => validateNeonEnv("test", bad)).join("\n");
    expect(message).not.toContain(PASSWORD);
    expect(message).not.toContain("postgresql://");
  });
});

describe("redact and maskHost", () => {
  it("removes connection strings, passwords and full hosts", () => {
    const connection = validateNeonEnv("production", branchVars("production", PROD_EP, { SEED_ADMIN_PASSWORD: "admin-secret-123" }));
    const text = [
      `url ${connection.databaseUrl}`,
      `pw ${PASSWORD} again ${encodeURIComponent(PASSWORD)}`,
      `at "${connection.pooled.host}" / ${connection.direct.host}`,
      "admin admin-secret-123",
    ].join("\n");
    const out = redact(text, connection);
    expect(out).not.toContain(PASSWORD);
    expect(out).not.toContain("admin-secret-123");
    expect(out).not.toContain(connection.pooled.host);
    expect(out).not.toContain(connection.direct.host);
    expect(out).toContain("postgresql://***");
    expect(out).toContain("ep-fake…-pooler.us-east-2.aws.neon.tech");
  });

  it("masks the endpoint id but keeps the pooled marker and region", () => {
    expect(maskHost(`${PROD_EP}-pooler.us-east-2.aws.neon.tech`)).toBe("ep-fake…-pooler.us-east-2.aws.neon.tech");
    expect(maskHost(`${PROD_EP}.us-east-2.aws.neon.tech`)).toBe("ep-fake….us-east-2.aws.neon.tech");
  });
});

describe("loadNeonTarget (temporary folder, never the real files)", () => {
  let dir: string;
  const ignored = () => true;
  const write = (target: string, vars: Record<string, string>) =>
    writeFileSync(
      path.join(dir, `.env.neon.${target}`),
      Object.entries(vars)
        .map(([k, v]) => `${k}="${v}"`)
        .join("\n")
    );

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "neon-guards-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("loads a valid file", () => {
    write("test", branchVars("test", TEST_EP));
    write("production", branchVars("production", PROD_EP));
    expect(loadNeonTarget("test", { root: dir, isGitIgnored: ignored }).pooled.endpointId).toBe(TEST_EP);
    expect(loadNeonTarget("production", { root: dir, isGitIgnored: ignored }).pooled.endpointId).toBe(PROD_EP);
  });

  it("refuses a missing file and the untouched template", () => {
    expect(problemsOf(() => loadNeonTarget("test", { root: dir, isGitIgnored: ignored })).join()).toMatch(/does not exist/);
    write("test", {
      NEON_BRANCH: "test",
      DATABASE_URL: "PASTE_TEST_BRANCH_POOLED_CONNECTION_STRING_HERE",
      DIRECT_URL: "PASTE_TEST_BRANCH_DIRECT_CONNECTION_STRING_HERE",
    });
    expect(problemsOf(() => loadNeonTarget("test", { root: dir, isGitIgnored: ignored })).join()).toMatch(/placeholder/);
  });

  it("refuses a file that git would commit", () => {
    write("test", branchVars("test", TEST_EP));
    expect(problemsOf(() => loadNeonTarget("test", { root: dir, isGitIgnored: () => false })).join()).toMatch(
      /not ignored by git/
    );
  });

  it("refuses when test and production point to the same Neon branch (either direction)", () => {
    write("production", branchVars("production", PROD_EP));
    write("test", branchVars("test", PROD_EP)); // test file filled with the production strings
    expect(problemsOf(() => loadNeonTarget("test", { root: dir, isGitIgnored: ignored })).join()).toMatch(/SAME Neon branch/);
    expect(problemsOf(() => loadNeonTarget("production", { root: dir, isGitIgnored: ignored })).join()).toMatch(
      /SAME Neon branch/
    );
  });

  it("allows destructive operations only on the test branch, proven different from production", () => {
    write("test", branchVars("test", TEST_EP));
    write("production", branchVars("production", PROD_EP));
    expect(loadNeonTarget("test", { root: dir, destructive: true, isGitIgnored: ignored }).target).toBe("test");
    expect(
      problemsOf(() => loadNeonTarget("production", { root: dir, destructive: true, isGitIgnored: ignored })).join()
    ).toMatch(/only against the test branch/);
  });

  it("refuses destructive operations when production cannot be compared", () => {
    write("test", branchVars("test", TEST_EP));
    expect(problemsOf(() => loadNeonTarget("test", { root: dir, destructive: true, isGitIgnored: ignored })).join()).toMatch(
      /must exist with valid connection strings/
    );
  });
});

describe("which migrations folder Prisma uses", () => {
  const PG_NAMES = readdirSync(path.join(ROOT, "prisma", "postgres", "migrations"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  const SQLITE_NAMES = readdirSync(path.join(ROOT, "prisma", "migrations"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  // The exact shape Prisma 6 prints (label included, which is fixed text).
  const statusOutput = (names: string[]) =>
    `${names.length} migration${names.length > 1 ? "s" : ""} found in prisma/migrations\n` +
    `Following migration${names.length > 1 ? "s" : ""} have not yet been applied:\n${names.join("\n")}\n\n` +
    "To apply migrations in development run prisma migrate dev.";

  it("the two folders are distinguishable (different counts and names)", () => {
    expect(PG_NAMES).toEqual(["20261230120000_init"]);
    expect(SQLITE_NAMES.length).not.toBe(PG_NAMES.length);
    expect(SQLITE_NAMES.some((n) => PG_NAMES.includes(n))).toBe(false);
  });

  it("accepts Prisma output that lists exactly the PostgreSQL migrations", () => {
    expect(checkReportedMigrations(statusOutput(PG_NAMES), PG_NAMES)).toEqual([]);
    expect(checkReportedMigrations("1 migration found in prisma/migrations\n\nDatabase schema is up to date!", PG_NAMES)).toEqual([]);
  });

  it("refuses when Prisma read the SQLite migrations (or nothing)", () => {
    expect(checkReportedMigrations(statusOutput(SQLITE_NAMES), PG_NAMES).join("\n")).toMatch(/wrong migrations folder/);
    expect(checkReportedMigrations(statusOutput(SQLITE_NAMES), PG_NAMES).join("\n")).toMatch(/not in prisma\/postgres\/migrations/);
    expect(checkReportedMigrations("No migration found in prisma/migrations", PG_NAMES).join()).toMatch(/found 0/);
    expect(checkReportedMigrations("Error: P1001 cannot reach database", PG_NAMES).join()).toMatch(/did not report/);
  });

  it("replaces Prisma's fixed 'prisma/migrations' label with the real folder", () => {
    expect(relabelMigrationsFolder(statusOutput(PG_NAMES), "prisma/postgres/migrations")).toMatch(
      /^1 migration found in prisma\/postgres\/migrations$/m
    );
    expect(relabelMigrationsFolder("No migration found in prisma\\migrations", "prisma/postgres/migrations")).toBe(
      "No migration found in prisma/postgres/migrations"
    );
  });

  it("Prisma (installed version) takes the folder from the schema file's directory, and no config overrides it", () => {
    const cli = readFileSync(path.join(ROOT, "node_modules", "prisma", "build", "index.js"), "utf8");
    // migrationsDirPath = config.migrations.path ?? join(primaryDatasourceDirectory ?? schemaRootDir ?? cwd/prisma, "migrations")
    expect(cli).toMatch(/primaryDatasourceDirectory\?\?\w+\?\.schemaRootDir\?\?/);
    expect(cli).toMatch(/migrationsDirPath:\w+\?\.migrations\?\.path\?\?\w+\.default\.join\(\w+,"migrations"\)/);
    // primaryDatasourceDirectory = dirname(file that contains the datasource)
    expect(cli).toMatch(/sourceFilePath;return \w+\?\w+\.default\.dirname\(\w+\):null/);
    // ...and the label is fixed text, not the real path
    expect(cli).toContain("found in prisma/migrations");
    for (const config of ["prisma.config.ts", "prisma.config.js", "prisma.config.mjs", "prisma.config.cjs"]) {
      expect(existsSync(path.join(ROOT, config)), `${config} would override migrations.path`).toBe(false);
    }
  });
});

describe("seedPreflightProblems (neon:seed, before any connection)", () => {
  const ADMIN = { SEED_ADMIN_NAME: "Test Admin", SEED_ADMIN_EMAIL: "admin@example.invalid", SEED_ADMIN_PASSWORD: "admin-pass-1" };
  const DEMO_PW = "demo-pass-1"; // 11 characters
  const testVars = (extra: Record<string, string | undefined>) => ({ ...branchVars("test", TEST_EP), ...ADMIN, ...extra });
  const prodVars = (extra: Record<string, string | undefined>) => ({ ...branchVars("production", PROD_EP), ...ADMIN, ...extra });

  describe('test branch with SEED_DEMO_DATA="true"', () => {
    it("refuses a missing SEED_DEMO_PASSWORD", () => {
      for (const missing of [undefined, ""]) {
        expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "true", SEED_DEMO_PASSWORD: missing }))).toEqual([
          'SEED_DEMO_DATA="true" needs SEED_DEMO_PASSWORD in .env.neon.test (all demo users log in with it).',
        ]);
      }
    });

    it("refuses a SEED_DEMO_PASSWORD shorter than 8 characters", () => {
      for (const short of ["a", "1234567"]) {
        expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "true", SEED_DEMO_PASSWORD: short }))).toEqual([
          "SEED_DEMO_PASSWORD in .env.neon.test must be at least 8 characters.",
        ]);
      }
    });

    it("accepts a valid SEED_DEMO_PASSWORD (8 characters is enough)", () => {
      expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "true", SEED_DEMO_PASSWORD: DEMO_PW }))).toEqual([]);
      expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "true", SEED_DEMO_PASSWORD: "12345678" }))).toEqual([]);
      // the same spellings prisma/seed-options.ts accepts
      expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: " TRUE ", SEED_DEMO_PASSWORD: DEMO_PW }))).toEqual([]);
    });

    it("never puts a password into its messages", () => {
      const messages = seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "true", SEED_DEMO_PASSWORD: "short1" })).join("\n");
      expect(messages).not.toContain("short1");
      expect(messages).not.toContain(ADMIN.SEED_ADMIN_PASSWORD);
    });
  });

  it("does not need SEED_DEMO_PASSWORD when demo data is off or unset", () => {
    expect(seedPreflightProblems("test", testVars({}))).toEqual([]);
    expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "false" }))).toEqual([]);
  });

  it("refuses an unrecognised SEED_DEMO_DATA value", () => {
    expect(seedPreflightProblems("test", testVars({ SEED_DEMO_DATA: "yes", SEED_DEMO_PASSWORD: DEMO_PW }))).toEqual([
      'SEED_DEMO_DATA in .env.neon.test must be "true" or "false".',
    ]);
  });

  it("requires the admin variables, at least 8 characters on test", () => {
    expect(seedPreflightProblems("test", { ...testVars({}), SEED_ADMIN_EMAIL: undefined }).join()).toMatch(
      /Add SEED_ADMIN_NAME, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to \.env\.neon\.test/
    );
    expect(seedPreflightProblems("test", testVars({ SEED_ADMIN_PASSWORD: "1234567" }))).toEqual([
      "SEED_ADMIN_PASSWORD in .env.neon.test must be at least 8 characters.",
    ]);
  });

  describe("production restrictions (unchanged)", () => {
    it("accepts admin-only seeding with a 12+ character admin password", () => {
      expect(seedPreflightProblems("production", prodVars({ SEED_ADMIN_PASSWORD: "twelve-chars" }))).toEqual([]);
      expect(seedPreflightProblems("production", prodVars({ SEED_ADMIN_PASSWORD: "twelve-chars", SEED_DEMO_DATA: "false" }))).toEqual([]);
    });

    it("refuses a production admin password under 12 characters", () => {
      expect(seedPreflightProblems("production", prodVars({ SEED_ADMIN_PASSWORD: "eleven-char" }))).toEqual([
        "The production SEED_ADMIN_PASSWORD must be at least 12 characters.",
      ]);
    });

    it("refuses any demo data setting in the production file, even with a valid demo password", () => {
      for (const value of ["true", "TRUE", "yes"]) {
        expect(
          seedPreflightProblems("production", prodVars({ SEED_ADMIN_PASSWORD: "twelve-chars", SEED_DEMO_DATA: value, SEED_DEMO_PASSWORD: DEMO_PW }))
        ).toEqual(["SEED_DEMO_DATA must not be enabled in the production file."]);
      }
    });
  });

  it("runs in neon:seed before the first connection, the client switch and the seed", () => {
    const neon = readFileSync(path.join(ROOT, "scripts", "neon.ts"), "utf8");
    const seed = neon.slice(neon.indexOf("  // seed\n"));
    const preflight = seed.indexOf("seedPreflightProblems(target, connection.vars)");
    expect(preflight).toBeGreaterThan(-1);
    expect(seed.indexOf("throw new NeonGuardError(preflight)")).toBeGreaterThan(preflight);
    expect(seed.indexOf("throw new NeonGuardError(preflight)")).toBeLessThan(seed.indexOf("migrationStatus(connection)"));
    expect(seed.indexOf("migrationStatus(connection)")).toBeLessThan(seed.indexOf("withPostgresClient("));
  });
});

describe("the Neon scripts themselves", () => {
  // Code only: the doc comments name the forbidden commands on purpose.
  const source = readFileSync(path.join(ROOT, "scripts", "neon.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("never use commands that reset, push or drop the database", () => {
    for (const forbidden of [/\breset\b/, /["']push["']/, /["']dev["']/, /force-reset/, /accept-data-loss/, /["']--url["']/]) {
      expect(source).not.toMatch(forbidden);
    }
    expect(source).toMatch(/"migrate", "deploy"/);
  });

  it("require --confirm-production before writing to production", () => {
    expect(source).toMatch(/requireProductionConfirmation\(target, confirmed, "Migrating"\)/);
    expect(source).toMatch(/requireProductionConfirmation\(target, confirmed, "Seeding"\)/);
  });

  it("detect migrations that would drop or delete data", () => {
    expect(DESTRUCTIVE_SQL.test('DROP TABLE "User";')).toBe(true);
    expect(DESTRUCTIVE_SQL.test('ALTER TABLE "User" DROP COLUMN "name";')).toBe(true);
    expect(DESTRUCTIVE_SQL.test('TRUNCATE "User";')).toBe(true);
    expect(DESTRUCTIVE_SQL.test('DELETE FROM "User";')).toBe(true);
    expect(DESTRUCTIVE_SQL.test('CREATE TABLE "User" ("id" TEXT);')).toBe(false);
  });

  it("keep the real .env.neon.* files ignored by git (names only; contents are never read)", () => {
    for (const file of [".env.neon.production", ".env.neon.test"]) {
      const result = spawnSync("git", ["check-ignore", "--quiet", "--no-index", file], { cwd: ROOT });
      expect(result.status, `${file} must be git-ignored`).toBe(0);
    }
  });
});
