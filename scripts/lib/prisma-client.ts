/**
 * Prisma generates ONE client at a time (node_modules/.prisma/client), built
 * for either SQLite (local development) or PostgreSQL (production). These
 * helpers switch to the PostgreSQL client for a task and ALWAYS switch back
 * to SQLite afterwards, even when the task fails or Ctrl+C is pressed.
 *
 * Stop `npm run dev` first: on Windows the running server locks the Prisma
 * engine file, and `prisma generate` cannot replace it.
 * Generating a client makes no database connection.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(__dirname, "..", "..");
const CLIENT_INDEX = path.join(ROOT, "node_modules", ".prisma", "client", "index.js");
export const isWindows = process.platform === "win32";

/** Runs `npx <args>` in the project root with inherited output; returns the exit code. */
export function runNpx(label: string, args: string[]): number {
  console.log(`\n> ${label}`);
  const result = spawnSync(isWindows ? "npx.cmd" : "npx", args, { cwd: ROOT, stdio: "inherit", shell: isWindows });
  return result.status ?? 1;
}

/** "sqlite" or "postgresql": the database the generated Prisma client was built for. */
export function generatedClientProvider(): string | null {
  try {
    return readFileSync(CLIENT_INDEX, "utf8").match(/"activeProvider":\s*"(\w+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

let interrupted = false;
let sigintHooked = false;
/** True after Ctrl+C. The running step stops; the SQLite client is still restored. */
export function wasInterrupted(): boolean {
  return interrupted;
}

/**
 * Generates the PostgreSQL client, runs `task`, then always regenerates the
 * SQLite client. Returns the task's exit code (non-zero if anything failed).
 */
export async function withPostgresClient(task: () => number | Promise<number>): Promise<number> {
  if (!sigintHooked) {
    sigintHooked = true;
    process.on("SIGINT", () => {
      interrupted = true;
    });
  }

  let exitCode = 1;
  try {
    const generated = runNpx("Generate the PostgreSQL Prisma client", [
      "prisma",
      "generate",
      "--schema",
      "prisma/postgres/schema.prisma",
    ]);
    if (generated !== 0 || generatedClientProvider() !== "postgresql") {
      console.error("\nCould not generate the PostgreSQL client. Is `npm run dev` still running? Stop it and try again.");
    } else if (!interrupted) {
      exitCode = await task();
    }
  } finally {
    const restored = runNpx("Restore the SQLite Prisma client (local development)", ["prisma", "generate"]);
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
  return interrupted ? 130 : exitCode;
}
