/**
 * Runs the DevGrowth dev server against the Neon TEST branch.
 *
 *   npm run dev:neon:test      ->  http://localhost:3100
 *
 * 1. Validates .env.neon.test (git-ignored, NEON_BRANCH="test", real Neon
 *    pooled + direct strings) AND proves it is not production: the endpoint
 *    must differ from the one in .env.neon.production (that file is only
 *    read for the comparison; it is never connected to or changed).
 * 2. Generates the PostgreSQL Prisma client.
 * 3. Starts `next dev` on port 3100 with build folder .next-neon-test, so
 *    the normal `npm run dev` (port 3000, .next) is never touched.
 *    DATABASE_URL etc. come only from .env.neon.test; GitHub sync is off.
 *    All output is redacted (no connection strings, passwords or hosts).
 * 4. When the server stops (Ctrl+C, closed window, crash), ALWAYS rebuilds
 *    the SQLite Prisma client for local development, retrying while Windows
 *    still locks the engine file.
 *
 * There is no option to select another branch: the target is fixed to "test".
 * The script itself writes nothing to any database.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { buildNeonDevEnv, NEON_DEV_DIST_DIR, NEON_DEV_PORT } from "./neon/dev-env";
import { loadNeonTarget, maskHost, NeonGuardError, redact, type NeonConnection } from "./neon/guards";
import { generatedClientProvider, isWindows, ROOT, runNpx } from "./lib/prisma-client";

const STOP_TIMEOUT_MS = 15_000;
const RESTORE_ATTEMPTS = 4;
const RESTORE_RETRY_MS = 3_000;

let child: ChildProcess | null = null;
let stopping = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port);
  });
}

/** Kills the dev server and everything it started (Next.js runs worker processes). */
function killTree(proc: ChildProcess): void {
  if (proc.exitCode !== null || proc.pid === undefined) return;
  if (isWindows) spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  else proc.kill("SIGKILL");
}

function requestStop(signal: NodeJS.Signals): void {
  if (stopping) return; // a second Ctrl+C must not interrupt the restore
  stopping = true;
  console.log(`\n${signal}: stopping the Neon test server, then restoring the SQLite Prisma client...`);
  if (!child) return; // not started yet: main() stops before starting it
  // On Windows, Ctrl+C already reaches the server (same console); elsewhere, forward it.
  if (!isWindows || signal !== "SIGINT") child.kill("SIGINT");
  const proc = child;
  setTimeout(() => killTree(proc), STOP_TIMEOUT_MS).unref();
}

/** Copies the server's output line by line, with credentials removed. */
function pipeRedacted(stream: NodeJS.ReadableStream | null, out: NodeJS.WriteStream, connection: NeonConnection): void {
  if (!stream) return;
  let pending = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    pending += chunk;
    const lastBreak = pending.lastIndexOf("\n");
    if (lastBreak === -1) return;
    out.write(redact(pending.slice(0, lastBreak + 1), connection));
    pending = pending.slice(lastBreak + 1);
  });
  stream.on("end", () => {
    if (pending) out.write(redact(pending, connection));
  });
}

async function runServer(connection: NeonConnection): Promise<number> {
  const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
  child = spawn(process.execPath, [nextBin, "dev", "--turbopack", "--port", String(NEON_DEV_PORT)], {
    cwd: ROOT,
    env: buildNeonDevEnv(connection, process.env),
    stdio: ["inherit", "pipe", "pipe"],
    shell: false,
  });
  pipeRedacted(child.stdout, process.stdout, connection);
  pipeRedacted(child.stderr, process.stderr, connection);

  return new Promise<number>((resolve) => {
    child!.once("error", (error) => {
      console.error(`Could not start Next.js: ${redact(error.message, connection)}`);
      resolve(1);
    });
    child!.once("exit", (code, signal) => {
      killTree(child!); // leftover workers would keep the Prisma engine file locked
      resolve(stopping ? 0 : code ?? (signal ? 1 : 0));
    });
  });
}

async function restoreSqliteClient(): Promise<boolean> {
  for (let attempt = 1; attempt <= RESTORE_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      console.log(`  The Prisma engine file may still be locked; retrying in ${RESTORE_RETRY_MS / 1000}s...`);
      await sleep(RESTORE_RETRY_MS);
    }
    const code = runNpx(`Restore the SQLite Prisma client (attempt ${attempt}/${RESTORE_ATTEMPTS})`, ["prisma", "generate"]);
    if (code === 0 && generatedClientProvider() === "sqlite") return true;
  }
  return false;
}

async function main(): Promise<number> {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) {
    process.on(signal, () => requestStop(signal));
  }

  let clientChanged = false;
  let exitCode = 1;
  try {
    // Fixed target. `destructive: true` = also prove it is NOT production
    // (.env.neon.production must exist and use a different Neon endpoint),
    // because the running app writes whatever you create in the browser.
    const connection = loadNeonTarget("test", { root: ROOT, destructive: true });
    console.log("\nNeon test server");
    console.log(`  Branch:      ${connection.vars.NEON_BRANCH} (.env.neon.test, verified different from production)`);
    console.log(`  Database:    ${maskHost(connection.pooled.host)} / ${connection.pooled.database}`);
    console.log(`  App URL:     http://localhost:${NEON_DEV_PORT}`);
    console.log(`  Build dir:   ${NEON_DEV_DIST_DIR}   GitHub sync: off`);

    if (!(await portIsFree(NEON_DEV_PORT))) {
      throw new NeonGuardError([`Port ${NEON_DEV_PORT} is already in use. Is the Neon test server already running?`]);
    }

    clientChanged = true;
    const generated = runNpx("Generate the PostgreSQL Prisma client", [
      "prisma",
      "generate",
      "--schema",
      "prisma/postgres/schema.prisma",
    ]);
    if (generated !== 0 || generatedClientProvider() !== "postgresql") {
      throw new NeonGuardError([
        "Could not generate the PostgreSQL Prisma client. Stop every other Next.js server (npm run dev) and try again.",
      ]);
    }
    if (stopping) return 130; // `finally` still restores SQLite

    console.log(`\n> Starting Next.js on http://localhost:${NEON_DEV_PORT} (Ctrl+C stops it and restores SQLite)\n`);
    exitCode = await runServer(connection);
  } catch (error) {
    console.error(`\n${error instanceof NeonGuardError ? error.message : redact(String(error))}`);
    exitCode = 1;
  } finally {
    if (clientChanged) {
      console.log("\nRestoring the local SQLite Prisma client...");
      if (await restoreSqliteClient()) {
        console.log("Local Prisma client restored: sqlite.");
      } else {
        console.error(
          `\nWARNING: the Prisma client is "${generatedClientProvider() ?? "unknown"}", not "sqlite".` +
            "\nStop every Next.js server and run `npx prisma generate` before `npm run dev`."
        );
        exitCode = 1;
      }
    }
  }
  return exitCode;
}

main().then((code) => process.exit(code));
