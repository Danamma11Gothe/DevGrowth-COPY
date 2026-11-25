import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";

/**
 * Runs ONCE before all tests:
 *   1. deletes the throwaway test database file (prisma/test.db) if it exists
 *   2. builds a fresh one by applying the real migrations (`migrate deploy`)
 *
 * dev.db is never touched: the path below is fixed and checked.
 */
const TEST_DATABASE_URL = "file:./test.db";
const TEST_DB_FILE = path.resolve(process.cwd(), "prisma", "test.db");

export default function globalSetup() {
  if (path.basename(TEST_DB_FILE) !== "test.db") {
    throw new Error("Refusing to delete a database that is not test.db.");
  }
  for (const file of [TEST_DB_FILE, `${TEST_DB_FILE}-journal`]) {
    if (existsSync(file)) rmSync(file);
  }

  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
