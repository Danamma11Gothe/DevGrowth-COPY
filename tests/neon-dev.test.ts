import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildNeonDevEnv, ISOLATED_ENV_KEYS, NEON_DEV_DIST_DIR, NEON_DEV_PORT } from "../scripts/neon/dev-env";
import { validateNeonEnv } from "../scripts/neon/guards";

/**
 * `npm run dev:neon:test` (scripts/neon-dev.ts): the dev server against the
 * Neon TEST branch. Offline: fake connection strings, no server, no network.
 */
const ROOT = path.resolve(__dirname, "..");
const PASSWORD = "fake-pw-" + "abcdef123456";
const neonUrl = (endpoint: string, pooled: boolean) =>
  `postgresql://fake_owner:${PASSWORD}@${endpoint}${pooled ? "-pooler" : ""}.eu-central-1.aws.neon.tech/neondb?sslmode=require`;
const connectionFor = (target: "test" | "production", endpoint: string) =>
  validateNeonEnv(target, {
    NEON_BRANCH: target,
    DATABASE_URL: neonUrl(endpoint, true),
    DIRECT_URL: neonUrl(endpoint, false),
    SEED_ADMIN_PASSWORD: "seed-admin-secret",
    SEED_DEMO_PASSWORD: "seed-demo-secret",
  });
const TEST = connectionFor("test", "ep-fake-test-000002");

/** A shell / local .env as it looks on a developer machine. */
const LOCAL_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "production", // must not leak through: the Neon dev server always runs in development mode
  PATH: process.env.PATH,
  DATABASE_URL: "file:./dev.db",
  SEED_ADMIN_PASSWORD: "local-admin-pw",
  SEED_DEMO_PASSWORD: "local-demo-pw",
  SEED_DEMO_DATA: "true",
  GITHUB_SYNC_ENABLED: "true",
  GITHUB_TOKEN: "local-token-value",
  __NEXT_PROCESSED_ENV: "true",
  AUTH_SECRET: "local-auth-secret",
};

describe("buildNeonDevEnv", () => {
  const env = buildNeonDevEnv(TEST, LOCAL_ENV);

  it("connects only to the test branch (pooled string for the app)", () => {
    expect(env.DATABASE_URL).toBe(TEST.databaseUrl);
    expect(env.DIRECT_URL).toBe(TEST.directUrl);
    expect(env.NEON_BRANCH).toBe("test");
  });

  it("turns GitHub sync off and drops the token", () => {
    expect(env.GITHUB_SYNC_ENABLED).toBe("false");
    expect(env.GITHUB_TOKEN).toBe("");
  });

  it("blanks every isolated variable not taken from .env.neon.test (the seed passwords too)", () => {
    for (const key of ISOLATED_ENV_KEYS) {
      if (["DATABASE_URL", "DIRECT_URL", "NEON_BRANCH"].includes(key)) continue;
      expect(env[key], key).toBe("");
    }
    const all = JSON.stringify(env);
    for (const leaked of ["file:./dev.db", "local-admin-pw", "local-demo-pw", "local-token-value", "seed-admin-secret", "seed-demo-secret"]) {
      expect(all).not.toContain(leaked);
    }
  });

  it("uses its own port and build folder, never the normal dev server's", () => {
    expect(NEON_DEV_PORT).toBe(3100);
    expect(env.NEXT_DIST_DIR).toBe(NEON_DEV_DIST_DIR);
    expect(NEON_DEV_DIST_DIR).not.toBe(".next");
  });

  it("keeps unrelated settings (AUTH_SECRET) and lets Next.js load .env again", () => {
    expect(env.AUTH_SECRET).toBe("local-auth-secret");
    expect(env.__NEXT_PROCESSED_ENV).toBeUndefined();
    expect(env.NODE_ENV).toBe("development");
  });

  it("refuses a production connection", () => {
    expect(() => buildNeonDevEnv(connectionFor("production", "ep-fake-prod-000001"), LOCAL_ENV)).toThrow(/only against the Neon test branch/);
  });
});

describe("Next.js .env loading cannot override the Neon test settings", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "neon-dev-env-"));
    // A local .env with everything that must NOT reach the Neon test server.
    writeFileSync(
      path.join(dir, ".env"),
      [
        'DATABASE_URL="file:./dev.db"',
        'DIRECT_URL="file:./dev.db"',
        'NEON_BRANCH="production"',
        'GITHUB_SYNC_ENABLED="true"',
        'GITHUB_TOKEN="local-token-value"',
        'SEED_ADMIN_PASSWORD="local-admin-pw"',
        'AUTH_SECRET="from-dot-env"',
        'ALLOW_SELF_REGISTRATION="true"',
      ].join("\n")
    );
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("real @next/env in a child process: Neon values win, other .env values still load", () => {
    const base = { ...LOCAL_ENV };
    delete base.AUTH_SECRET; // so the AUTH_SECRET from the temp .env is what loads
    const script = `
      const { loadEnvConfig } = require(${JSON.stringify(path.join(ROOT, "node_modules", "@next", "env"))});
      loadEnvConfig(process.argv[1], true, { info() {}, error() {} });
      const keys = ["DATABASE_URL","DIRECT_URL","NEON_BRANCH","GITHUB_SYNC_ENABLED","GITHUB_TOKEN","SEED_ADMIN_PASSWORD","AUTH_SECRET","ALLOW_SELF_REGISTRATION"];
      console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, process.env[k]]))));`;
    const result = spawnSync(process.execPath, ["-e", script, dir], { env: buildNeonDevEnv(TEST, base), encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    const loaded = JSON.parse(result.stdout.trim());
    expect(loaded).toEqual({
      DATABASE_URL: TEST.databaseUrl,
      DIRECT_URL: TEST.directUrl,
      NEON_BRANCH: "test",
      GITHUB_SYNC_ENABLED: "false",
      GITHUB_TOKEN: "",
      SEED_ADMIN_PASSWORD: "",
      AUTH_SECRET: "from-dot-env",
      ALLOW_SELF_REGISTRATION: "true",
    });
  });
});

describe("scripts/neon-dev.ts safety", () => {
  const code = readFileSync(path.join(ROOT, "scripts", "neon-dev.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("is fixed to the test branch and proves it is not production", () => {
    const calls = code.match(/loadNeonTarget\([^)]*\)/g) ?? [];
    expect(calls).toEqual(['loadNeonTarget("test", { root: ROOT, destructive: true })']);
    expect(code).not.toMatch(/process\.argv/); // no way to pass another target
  });

  it("always restores the SQLite client in `finally`, with retries", () => {
    const finallyBlock = code.slice(code.indexOf("} finally {"));
    expect(finallyBlock).toMatch(/restoreSqliteClient\(\)/);
    expect(code).toMatch(/\["prisma", "generate"\]/);
    expect(code).toMatch(/generatedClientProvider\(\) === "sqlite"/);
  });

  it("handles Ctrl+C, termination and closed windows, and kills the server's workers", () => {
    expect(code).toMatch(/\["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"\]/);
    expect(code).toMatch(/taskkill", \["\/pid", String\(proc\.pid\), "\/T", "\/F"\]/);
  });

  it("starts Next.js without a shell, with redacted output, and never runs database commands", () => {
    expect(code).toMatch(/shell: false/);
    expect(code).toMatch(/pipeRedacted\(child\.stdout/);
    expect(code).toMatch(/pipeRedacted\(child\.stderr/);
    expect(code).not.toMatch(/\b(migrate|db push|db seed|seed\.ts|reset|--url)\b/);
  });

  it("is wired up as npm run dev:neon:test", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
    expect(pkg.scripts["dev:neon:test"]).toBe("tsx scripts/neon-dev.ts");
    expect(pkg.scripts.dev).toBe("next dev --turbopack");
  });
});
