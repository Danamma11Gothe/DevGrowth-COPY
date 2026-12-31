import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { containsText, databaseProvider } from "@/lib/db-provider";
import { db } from "@/lib/db";
import { listFeedback } from "@/services/feedback-list.service";
import type { FeedbackFilters } from "@/validations/feedback-list.schema";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("databaseProvider", () => {
  it("SQLite for local file URLs (and when unset)", () => {
    expect(databaseProvider("file:./dev.db")).toBe("sqlite");
    expect(databaseProvider("file:./test.db")).toBe("sqlite");
    expect(databaseProvider(undefined)).toBe("sqlite");
    expect(databaseProvider("")).toBe("sqlite");
  });

  it("PostgreSQL for postgres:// and postgresql:// URLs (Neon)", () => {
    // Fake Neon-style address (format only; no such host or credentials)
    expect(databaseProvider("postgresql://fake-user:fake-password@ep-fake-000000-pooler.example.invalid/db?sslmode=require")).toBe(
      "postgresql"
    );
    expect(databaseProvider("postgres://user:pw@localhost:5432/db")).toBe("postgresql");
    expect(databaseProvider("  POSTGRESQL://user:pw@host/db ")).toBe("postgresql");
  });

  it("reads DATABASE_URL by default (the unit tests run on SQLite)", () => {
    expect(databaseProvider()).toBe("sqlite");
  });
});

describe("containsText", () => {
  it("SQLite: plain contains, exactly the filter the app always used", () => {
    expect(containsText("Null", "sqlite")).toEqual({ contains: "Null" });
  });

  it("PostgreSQL: contains with mode insensitive", () => {
    expect(containsText("Null", "postgresql")).toEqual({ contains: "Null", mode: "insensitive" });
  });
});

describe("feedback search filter per database", () => {
  const filters: FeedbackFilters = { page: 1, pageSize: 25, q: "Null Check" } as FeedbackFilters;
  const admin = { id: "admin-id", role: "ADMIN" as const };

  /** The `where` the service sends to Prisma (queries are intercepted, nothing hits a database). */
  async function searchWhere(): Promise<unknown> {
    const count = vi.spyOn(db.reviewComment, "count").mockResolvedValue(0 as never);
    vi.spyOn(db.reviewComment, "findMany").mockResolvedValue([] as never);
    await listFeedback(admin, filters);
    return count.mock.calls[0]?.[0];
  }

  it("SQLite: search uses plain contains on the comment and the PR title", async () => {
    expect(JSON.stringify(await searchWhere())).toContain(
      JSON.stringify({ OR: [{ comment: { contains: "Null Check" } }, { pullRequest: { title: { contains: "Null Check" } } }] })
    );
  });

  it("PostgreSQL: search adds mode insensitive to both", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pw@example.invalid/db");
    const insensitive = { contains: "Null Check", mode: "insensitive" };
    expect(JSON.stringify(await searchWhere())).toContain(
      JSON.stringify({ OR: [{ comment: insensitive }, { pullRequest: { title: insensitive } }] })
    );
  });
});
