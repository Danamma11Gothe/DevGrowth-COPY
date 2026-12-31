/**
 * Safety checks for every script that talks to Neon (scripts/neon.ts).
 *
 * Everything here is offline: it reads the git-ignored .env.neon.<target>
 * files and inspects the connection strings, but never connects. Nothing in
 * this module prints a password or a full connection string.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const NEON_TARGETS = ["production", "test"] as const;
export type NeonTarget = (typeof NEON_TARGETS)[number];

export class NeonGuardError extends Error {
  constructor(readonly problems: string[]) {
    super(`Refusing to continue:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "NeonGuardError";
  }
}

export function isNeonTarget(value: unknown): value is NeonTarget {
  return (NEON_TARGETS as readonly unknown[]).includes(value);
}

/** `.env.neon.production` / `.env.neon.test` (git-ignored by the `.env*` rule). */
export function neonEnvFileName(target: NeonTarget): string {
  return `.env.neon.${target}`;
}

/**
 * Minimal .env parser: KEY=value, KEY="value", KEY='value', optional
 * `export`, full-line # comments. Values are never logged.
 */
export function parseEnvFile(text: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, ""); // inline comment after an unquoted value
    }
    vars[match[1]] = value;
  }
  return vars;
}

export type NeonUrlInfo = {
  host: string;
  /** "ep-…" without the "-pooler" suffix: identifies the Neon branch's compute endpoint. */
  endpointId: string;
  pooled: boolean;
  database: string;
  user: string;
  password: string;
  sslmode: string;
};

const SAFE_SSL_MODES = ["require", "verify-ca", "verify-full"];

/** Parses a Neon connection string; returns the problems instead of throwing. */
export function inspectNeonUrl(name: string, url: string | undefined): { info?: NeonUrlInfo; problems: string[] } {
  if (!url || !url.trim()) return { problems: [`${name} is empty.`] };
  if (/PASTE_|<|>/.test(url)) return { problems: [`${name} still contains the template placeholder.`] };
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    return { problems: [`${name} must start with postgresql:// (a Neon connection string).`] };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { problems: [`${name} is not a valid connection string (check that it was pasted on one line).`] };
  }

  const problems: string[] = [];
  const host = parsed.hostname.toLowerCase();
  const firstLabel = host.split(".")[0] ?? "";
  const pooled = firstLabel.endsWith("-pooler");
  const endpointId = pooled ? firstLabel.slice(0, -"-pooler".length) : firstLabel;
  const sslmode = parsed.searchParams.get("sslmode") ?? "";
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  if (!host.endsWith(".neon.tech")) problems.push(`${name} does not point to a Neon host (*.neon.tech).`);
  if (!/^ep-[a-z0-9-]+$/.test(endpointId)) problems.push(`${name} has no Neon endpoint id (ep-…) in its host.`);
  if (!database) problems.push(`${name} has no database name.`);
  if (!SAFE_SSL_MODES.includes(sslmode)) {
    problems.push(`${name} must use TLS: keep "sslmode=require" from the Neon connection string.`);
  }

  return {
    info: {
      host,
      endpointId,
      pooled,
      database,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      sslmode,
    },
    problems,
  };
}

export type NeonConnection = {
  target: NeonTarget;
  databaseUrl: string;
  directUrl: string;
  pooled: NeonUrlInfo;
  direct: NeonUrlInfo;
  /** All variables from the file (SEED_ADMIN_* etc.). Never print these. */
  vars: Record<string, string>;
};

/** Checks the variables of one .env.neon.<target> file. Offline. */
export function validateNeonEnv(target: NeonTarget, vars: Record<string, string>): NeonConnection {
  const problems: string[] = [];
  const file = neonEnvFileName(target);

  if (vars.NEON_BRANCH !== target) {
    problems.push(
      `${file} must contain NEON_BRANCH="${target}" (found ${vars.NEON_BRANCH ? `"${vars.NEON_BRANCH}"` : "nothing"}).`
    );
  }

  const pooled = inspectNeonUrl("DATABASE_URL", vars.DATABASE_URL);
  const direct = inspectNeonUrl("DIRECT_URL", vars.DIRECT_URL);
  problems.push(...pooled.problems, ...direct.problems);

  if (pooled.info && !pooled.info.pooled) {
    problems.push('DATABASE_URL must be the POOLED string (its host contains "-pooler").');
  }
  if (direct.info && direct.info.pooled) {
    problems.push('DIRECT_URL must be the DIRECT string (its host must NOT contain "-pooler").');
  }
  if (pooled.info && direct.info) {
    if (pooled.info.endpointId !== direct.info.endpointId) {
      problems.push("DATABASE_URL and DIRECT_URL point to different Neon branches (different ep-… ids).");
    }
    if (pooled.info.database !== direct.info.database) {
      problems.push("DATABASE_URL and DIRECT_URL use different database names.");
    }
  }

  if (problems.length || !pooled.info || !direct.info) throw new NeonGuardError(problems);
  return { target, databaseUrl: vars.DATABASE_URL, directUrl: vars.DIRECT_URL, pooled: pooled.info, direct: direct.info, vars };
}

/** The ep-… id of whatever DATABASE_URL / DIRECT_URL a file holds (lenient: for cross-checks). */
export function endpointIdsOf(vars: Record<string, string>): string[] {
  return ["DATABASE_URL", "DIRECT_URL"]
    .map((key) => inspectNeonUrl(key, vars[key]).info?.endpointId)
    .filter((id): id is string => Boolean(id));
}

/** "ep-cool-darkness-123456-pooler.us-east-2.aws.neon.tech" -> "ep-cool…-pooler.us-east-2.aws.neon.tech" */
export function maskHost(host: string): string {
  const [first, ...rest] = host.split(".");
  const pooled = first.endsWith("-pooler");
  const id = pooled ? first.slice(0, -"-pooler".length) : first;
  const masked = `${id.slice(0, 7)}…${pooled ? "-pooler" : ""}`;
  return [masked, ...rest].join(".");
}

/** Removes connection strings, passwords and full hosts from text before it is printed. */
export function redact(text: string, connection?: Pick<NeonConnection, "pooled" | "direct" | "vars">): string {
  let out = text.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgresql://***");
  if (connection) {
    const secrets = [
      connection.pooled.password,
      encodeURIComponent(connection.pooled.password),
      connection.direct.password,
      encodeURIComponent(connection.direct.password),
      connection.vars.SEED_ADMIN_PASSWORD,
      connection.vars.SEED_DEMO_PASSWORD,
    ].filter((s): s is string => Boolean(s) && s.length >= 4);
    for (const secret of secrets) out = out.split(secret).join("***");
    for (const host of [connection.pooled.host, connection.direct.host]) {
      out = out.split(host).join(maskHost(host));
    }
  }
  return out;
}

export type LoadOptions = {
  root: string;
  /** For destructive operations (Stage 5 tests): only the test branch, proven different from production. */
  destructive?: boolean;
  /** Returns true when git ignores the file. Injected in tests. */
  isGitIgnored?: (root: string, fileName: string) => boolean;
};

export function gitIgnores(root: string, fileName: string): boolean {
  const result = spawnSync("git", ["check-ignore", "--quiet", "--no-index", fileName], { cwd: root });
  return result.status === 0;
}

function readVars(root: string, target: NeonTarget): Record<string, string> | null {
  const file = path.join(root, neonEnvFileName(target));
  return existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : null;
}

/**
 * Loads and checks `.env.neon.<target>`, then cross-checks it against the
 * other target's file so production and test can never be the same branch.
 */
export function loadNeonTarget(target: NeonTarget, options: LoadOptions): NeonConnection {
  const { root, destructive = false, isGitIgnored = gitIgnores } = options;
  const file = neonEnvFileName(target);

  if (destructive && target !== "test") {
    throw new NeonGuardError([`Destructive operations run only against the test branch, never "${target}".`]);
  }
  const vars = readVars(root, target);
  if (!vars) throw new NeonGuardError([`${file} does not exist in ${root}.`]);
  if (!isGitIgnored(root, file)) {
    throw new NeonGuardError([`${file} is not ignored by git; it could be committed with its passwords.`]);
  }

  const connection = validateNeonEnv(target, vars);

  const other: NeonTarget = target === "production" ? "test" : "production";
  const otherVars = readVars(root, other);
  const otherIds = otherVars ? endpointIdsOf(otherVars) : [];
  if (otherIds.includes(connection.pooled.endpointId)) {
    throw new NeonGuardError([
      `${file} and ${neonEnvFileName(other)} point to the SAME Neon branch (same ep-… id). ` +
        "Copy the test strings from the separate \"test\" branch.",
    ]);
  }
  if (destructive && otherIds.length === 0) {
    throw new NeonGuardError([
      `${neonEnvFileName("production")} must exist with valid connection strings, so the scripts can prove ` +
        "the test branch is not production before writing to or deleting from it. " +
        "Paste the main branch's pooled and direct strings into it (it is only read for this comparison; " +
        "nothing connects to production).",
    ]);
  }
  return connection;
}

/**
 * Prisma 6 `migrate status` / `migrate deploy` print the FIXED text
 * "N migrations found in prisma/migrations", whatever folder they really read.
 * The folder actually used is <directory of the schema file>/migrations, i.e.
 * prisma/postgres/migrations for --schema prisma/postgres/schema.prisma.
 * This replaces the misleading label with the real folder.
 */
export function relabelMigrationsFolder(output: string, actualFolder: string): string {
  return output.replace(/((?:migrations?|No migration) found in) prisma[\\/]migrations\b/g, `$1 ${actualFolder}`);
}

/**
 * Cross-checks what Prisma reported against the folder we expect it to read:
 * the number of migrations it found, and every migration name it mentions.
 * The SQLite folder has a different count and different names, so reading the
 * wrong folder is caught here. Returns the problems (empty when all is well).
 */
export function checkReportedMigrations(output: string, expectedNames: string[]): string[] {
  const count = output.match(/(\d+) migrations? found in/)?.[1];
  const reported = count !== undefined ? Number(count) : /No migration found in/.test(output) ? 0 : null;
  if (reported === null) return ["Prisma did not report how many migrations it found; not continuing."];

  const problems: string[] = [];
  if (reported !== expectedNames.length) {
    problems.push(
      `Prisma found ${reported} migration(s), but prisma/postgres/migrations has ${expectedNames.length}. ` +
        "It may be reading the wrong migrations folder."
    );
  }
  const mentioned = [...output.matchAll(/^\s*(\d{14}_[A-Za-z0-9_]+)\s*$/gm)].map((m) => m[1]);
  const unknown = mentioned.filter((name) => !expectedNames.includes(name));
  if (unknown.length) {
    problems.push(`Prisma mentioned migrations that are not in prisma/postgres/migrations: ${unknown.join(", ")}.`);
  }
  return problems;
}

export const MIN_SEED_PASSWORD_LENGTH = 8;
export const MIN_PRODUCTION_ADMIN_PASSWORD_LENGTH = 12;

/**
 * Pre-flight checks for `neon:seed`, run on the variables of
 * .env.neon.<target> BEFORE any database connection or write. Catches the
 * settings prisma/seed.ts would only reject halfway through (after the
 * categories and the admin were already written). Messages never contain
 * the values themselves.
 */
export function seedPreflightProblems(target: NeonTarget, vars: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  const file = neonEnvFileName(target);
  const { SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_DEMO_PASSWORD } = vars;

  if (!SEED_ADMIN_NAME || !SEED_ADMIN_EMAIL || !SEED_ADMIN_PASSWORD) {
    problems.push(
      `Add SEED_ADMIN_NAME, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to ${file} ` +
        "(the local .env values are deliberately not used)."
    );
  } else if (target === "production" && SEED_ADMIN_PASSWORD.length < MIN_PRODUCTION_ADMIN_PASSWORD_LENGTH) {
    problems.push(`The production SEED_ADMIN_PASSWORD must be at least ${MIN_PRODUCTION_ADMIN_PASSWORD_LENGTH} characters.`);
  } else if (SEED_ADMIN_PASSWORD.length < MIN_SEED_PASSWORD_LENGTH) {
    problems.push(`SEED_ADMIN_PASSWORD in ${file} must be at least ${MIN_SEED_PASSWORD_LENGTH} characters.`);
  }

  if (target === "production") {
    // Unchanged production rule: demo data is never seeded into production.
    if (vars.SEED_DEMO_DATA && vars.SEED_DEMO_DATA !== "false") {
      problems.push("SEED_DEMO_DATA must not be enabled in the production file.");
    }
    return problems;
  }

  const demo = vars.SEED_DEMO_DATA?.trim().toLowerCase();
  if (demo && demo !== "true" && demo !== "false") {
    problems.push(`SEED_DEMO_DATA in ${file} must be "true" or "false".`);
  }
  if (demo === "true") {
    if (!SEED_DEMO_PASSWORD) {
      problems.push(`SEED_DEMO_DATA="true" needs SEED_DEMO_PASSWORD in ${file} (all demo users log in with it).`);
    } else if (SEED_DEMO_PASSWORD.length < MIN_SEED_PASSWORD_LENGTH) {
      problems.push(`SEED_DEMO_PASSWORD in ${file} must be at least ${MIN_SEED_PASSWORD_LENGTH} characters.`);
    }
  }
  return problems;
}

/** Statements that remove data. migrate scripts refuse migrations that contain them. */
export const DESTRUCTIVE_SQL = /\b(DROP\s+(TABLE|SCHEMA|DATABASE|COLUMN)|TRUNCATE|DELETE\s+FROM)\b/i;
