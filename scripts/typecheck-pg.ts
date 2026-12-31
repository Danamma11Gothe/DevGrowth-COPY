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
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const CLIENT_INDEX = path.join(ROOT, "node_modules", ".prisma", "client", "index.js");
const isWindows = process.platform === "win32";

function run(label: string, args: string[]): number {
  console.log(`\n> ${label}`);
  const result = spawnSync(isWindows ? "npx.cmd" : "npx", args, { cwd: ROOT, stdio: "inherit", shell: isWindows });
  return result.status ?? 1;
}

/** "sqlite" or "postgresql": the database the generated Prisma client was built for. */
function generatedClientProvider(): string | null {
  try {
    return readFileSync(CLIENT_INDEX, "utf8").match(/"activeProvider":\s*"(\w+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

// Ctrl+C: let the running step stop, then still restore the SQLite client below.
let interrupted = false;
process.on("SIGINT", () => {
  interrupted = true;
});

let exitCode = 1;
try {
  const generated = run("Generate the PostgreSQL Prisma client", [
    "prisma",
    "generate",
    "--schema",
    "prisma/postgres/schema.prisma",
  ]);
  if (generated !== 0 || generatedClientProvider() !== "postgresql") {
    console.error("\nCould not generate the PostgreSQL client. Is `npm run dev` still running? Stop it and try again.");
  } else if (!interrupted) {
    exitCode = run("Type-check against the PostgreSQL client", ["tsc", "--noEmit"]);
    console.log(exitCode === 0 ? "\nPostgreSQL type check passed." : "\nPostgreSQL type check FAILED (see above).");
  }
} finally {
  const restored = run("Restore the SQLite Prisma client (local development)", ["prisma", "generate"]);
  const provider = generatedClientProvider();
  if (restored !== 0 || provider !== "sqlite") {
    console.error(
      `\nWARNING: the Prisma client is now "${provider ?? "unknown"}", not "sqlite".` +
        "\nStop `npm run dev` and run `npx prisma generate` before developing locally."
    );
    exitCode = exitCode || 1;
  } else {
    console.log("\nLocal Prisma client restored: sqlite.");
  }
}
process.exit(interrupted ? 130 : exitCode);
