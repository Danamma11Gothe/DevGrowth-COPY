import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { assertE2eDatabase, E2E_DB_FILE } from "../support/env";
import { seedE2e } from "./seed";

/**
 * Builds a fresh prisma/e2e.db before the e2e server starts:
 *   1. guard: DATABASE_URL must be the e2e database (else stop)
 *   2. delete the old e2e.db file
 *   3. `prisma migrate deploy` (the real migrations, no reset command)
 *   4. small e2e seed
 * Run by `npm run e2e:server`, which playwright.config.ts starts.
 */
async function main() {
  assertE2eDatabase();
  for (const file of [E2E_DB_FILE, `${E2E_DB_FILE}-journal`]) {
    if (existsSync(file)) rmSync(file);
  }
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });

  const db = new PrismaClient();
  try {
    await seedE2e(db);
  } finally {
    await db.$disconnect();
  }
  console.log("[e2e] prisma/e2e.db created and seeded.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
