import { describe, expect, it } from "vitest";
import { shouldSeedDemoData } from "../prisma/seed-options";

/** Production-safe seeding switch (prisma/seed-options.ts). Pure: no database. */
const SQLITE = "file:./dev.db";
const POSTGRES = ["postgresql://fake-user:fake-password", "@ep-fake-000000-pooler.example.invalid/db"].join("");

describe("shouldSeedDemoData", () => {
  it("keeps the local SQLite behaviour: demo data when SEED_DEMO_DATA is unset", () => {
    expect(shouldSeedDemoData({ DATABASE_URL: SQLITE })).toBe(true);
    expect(shouldSeedDemoData({})).toBe(true);
  });

  it("lets SQLite turn demo data off explicitly", () => {
    expect(shouldSeedDemoData({ DATABASE_URL: SQLITE, SEED_DEMO_DATA: "false" })).toBe(false);
    expect(shouldSeedDemoData({ DATABASE_URL: SQLITE, SEED_DEMO_DATA: " FALSE " })).toBe(false);
  });

  it("seeds NO demo data into PostgreSQL by default", () => {
    expect(shouldSeedDemoData({ DATABASE_URL: POSTGRES })).toBe(false);
    expect(shouldSeedDemoData({ DATABASE_URL: POSTGRES, NEON_BRANCH: "production" })).toBe(false);
    expect(shouldSeedDemoData({ DATABASE_URL: POSTGRES, SEED_DEMO_DATA: "false" })).toBe(false);
  });

  it("never allows demo data into production", () => {
    expect(() =>
      shouldSeedDemoData({ DATABASE_URL: POSTGRES, SEED_DEMO_DATA: "true", NEON_BRANCH: "production" })
    ).toThrow(/never seeded into production/);
    // even if someone points a SQLite-looking setup at a production marker
    expect(() => shouldSeedDemoData({ DATABASE_URL: SQLITE, NEON_BRANCH: "production" })).toThrow(/production/);
  });

  it("allows demo data on PostgreSQL only for an explicit test or preview branch", () => {
    expect(shouldSeedDemoData({ DATABASE_URL: POSTGRES, SEED_DEMO_DATA: "true", NEON_BRANCH: "test" })).toBe(true);
    expect(shouldSeedDemoData({ DATABASE_URL: POSTGRES, SEED_DEMO_DATA: "true", NEON_BRANCH: "preview" })).toBe(true);
    expect(() => shouldSeedDemoData({ DATABASE_URL: POSTGRES, SEED_DEMO_DATA: "true" })).toThrow(/NEON_BRANCH/);
    expect(() =>
      shouldSeedDemoData({ DATABASE_URL: POSTGRES, SEED_DEMO_DATA: "true", NEON_BRANCH: "main" })
    ).toThrow(/NEON_BRANCH/);
  });

  it("rejects values other than true/false instead of guessing", () => {
    for (const value of ["yes", "1", "no", "ture"]) {
      expect(() => shouldSeedDemoData({ DATABASE_URL: SQLITE, SEED_DEMO_DATA: value })).toThrow(/"true" or "false"/);
    }
  });

  it("is decided in prisma/seed.ts before anything is written", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../prisma/seed.ts", import.meta.url), "utf8");
    const main = source.slice(source.indexOf("async function main()"));
    expect(main.indexOf("shouldSeedDemoData()")).toBeGreaterThan(-1);
    expect(main.indexOf("shouldSeedDemoData()")).toBeLessThan(main.indexOf("await seedCategories()"));
    expect(main).toMatch(/if \(withDemoData\) \{\s*await seedDemoData\(categoryIds\);/);
  });
});
