import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { addMember, makeCategory, makeComment, makeProject, makePullRequest, makeUser, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import {
  feedbackFiltersSchema,
  parseFeedbackSearchParams,
  toFeedbackQueryString,
  type FeedbackFilters,
} from "@/validations/feedback-list.schema";
import { getFeedbackFilterOptions, listFeedback } from "@/services/feedback-list.service";
import { listFeedbackAction } from "@/actions/feedback.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const filters = (extra: Partial<FeedbackFilters> = {}): FeedbackFilters => ({
  ...feedbackFiltersSchema.parse({}),
  ...extra,
});

/**
 * Alpha: reviewerA, devA, devB.   Beta: reviewerB, devA.
 * devA: PR in Alpha (2 comments), PR in Beta (1 comment). devB: PR in Alpha (1 comment).
 */
async function world() {
  const admin = await makeUser("ADMIN");
  const reviewerA = await makeUser("REVIEWER");
  const reviewerB = await makeUser("REVIEWER");
  const devA = await makeUser("DEVELOPER");
  const devB = await makeUser("DEVELOPER");
  const alpha = await makeProject("Alpha");
  const beta = await makeProject("Beta");
  for (const [p, u] of [[alpha, reviewerA], [alpha, devA], [alpha, devB], [beta, reviewerB], [beta, devA]] as const) {
    await addMember(p.id, u.id);
  }
  const security = await makeCategory("Security");
  const testing = await makeCategory("Testing");

  const prA1 = await makePullRequest(alpha.id, devA.id, { title: "Login form" });
  const prB1 = await makePullRequest(beta.id, devA.id, { title: "Upload endpoint" });
  const prA2 = await makePullRequest(alpha.id, devB.id, { title: "Checkout" });

  const c1 = await db.reviewComment.create({
    data: { pullRequestId: prA1.id, reviewerId: reviewerA.id, categoryId: security.id, comment: "Escape the HTML output", severity: "HIGH", status: "OPEN", createdAt: new Date("2026-09-10T12:00:00Z") },
  });
  const c2 = await db.reviewComment.create({
    data: { pullRequestId: prA1.id, reviewerId: reviewerA.id, categoryId: testing.id, comment: "Add a test for empty input", severity: "LOW", status: "RESOLVED", createdAt: new Date("2026-10-01T08:00:00Z") },
  });
  const c3 = await db.reviewComment.create({
    data: { pullRequestId: prB1.id, reviewerId: reviewerB.id, categoryId: security.id, comment: "Check the file type on the server", severity: "CRITICAL", status: "DISPUTED", createdAt: new Date("2026-10-15T23:30:00Z") },
  });
  const c4 = await db.reviewComment.create({
    data: { pullRequestId: prA2.id, reviewerId: reviewerA.id, categoryId: testing.id, comment: "Tests are flaky", severity: "MEDIUM", status: "NOT_APPLICABLE", createdAt: new Date("2026-11-02T09:00:00Z") },
  });
  return { admin, reviewerA, reviewerB, devA, devB, alpha, beta, security, testing, c1, c2, c3, c4 };
}

const ids = (page: { items: { id: string }[] }) => page.items.map((i) => i.id).sort();

describe("feedback filter parsing (URL query string)", () => {
  it("parses valid values and coerces numbers", () => {
    expect(
      parseFeedbackSearchParams({ status: "OPEN", severity: "HIGH", page: "3", pageSize: "50", from: "2026-01-31", q: "  null " })
    ).toMatchObject({ status: "OPEN", severity: "HIGH", page: 3, pageSize: 50, from: "2026-01-31", q: "null" });
  });

  it("falls back safely on invalid values instead of throwing", () => {
    const parsed = parseFeedbackSearchParams({
      status: "DONE",
      severity: "urgent",
      page: "-4",
      pageSize: "1000",
      from: "2026-02-30",
      to: "yesterday",
      q: "x".repeat(500),
      developerId: "",
    });
    expect(parsed).toEqual({
      q: undefined,
      developerId: undefined,
      projectId: undefined,
      categoryId: undefined,
      severity: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
      page: 1,
      pageSize: 20,
    });
  });

  it("takes the first value when a key is repeated", () => {
    expect(parseFeedbackSearchParams({ status: ["RESOLVED", "OPEN"] }).status).toBe("RESOLVED");
  });

  it("builds short query strings without defaults", () => {
    expect(toFeedbackQueryString(filters())).toBe("");
    expect(toFeedbackQueryString(filters({ status: "OPEN", page: 2, q: "a b" }))).toBe("q=a+b&status=OPEN&page=2");
  });
});

describe("listFeedback filters", () => {
  it("admin sees everything, newest first", async () => {
    const w = await world();
    const page = await listFeedback(w.admin, filters());
    expect(page.items.map((i) => i.id)).toEqual([w.c4.id, w.c3.id, w.c2.id, w.c1.id]);
    expect(page.total).toBe(4);
  });

  it("filters by developer, project, category, severity and status", async () => {
    const w = await world();
    expect(ids(await listFeedback(w.admin, filters({ developerId: w.devB.id })))).toEqual([w.c4.id]);
    expect(ids(await listFeedback(w.admin, filters({ projectId: w.beta.id })))).toEqual([w.c3.id]);
    expect(ids(await listFeedback(w.admin, filters({ categoryId: w.security.id })))).toEqual([w.c1.id, w.c3.id].sort());
    expect(ids(await listFeedback(w.admin, filters({ severity: "LOW" })))).toEqual([w.c2.id]);
    expect(ids(await listFeedback(w.admin, filters({ status: "DISPUTED" })))).toEqual([w.c3.id]);
  });

  it("combines filters with AND", async () => {
    const w = await world();
    const page = await listFeedback(w.admin, filters({ developerId: w.devA.id, categoryId: w.security.id, projectId: w.alpha.id }));
    expect(ids(page)).toEqual([w.c1.id]);
  });

  it("filters by an inclusive UTC date range", async () => {
    const w = await world();
    expect(ids(await listFeedback(w.admin, filters({ from: "2026-10-01", to: "2026-10-15" })))).toEqual(
      [w.c2.id, w.c3.id].sort()
    );
    expect(ids(await listFeedback(w.admin, filters({ from: "2026-11-01" })))).toEqual([w.c4.id]);
    expect(ids(await listFeedback(w.admin, filters({ to: "2026-09-10" })))).toEqual([w.c1.id]);
  });

  it("searches the comment text and the PR title", async () => {
    const w = await world();
    expect(ids(await listFeedback(w.admin, filters({ q: "file type" })))).toEqual([w.c3.id]);
    expect(ids(await listFeedback(w.admin, filters({ q: "Checkout" })))).toEqual([w.c4.id]);
  });

  // Runs on the database the suite uses: SQLite locally, PostgreSQL on the Neon test branch.
  it("search ignores upper/lower case in the comment text and the PR title", async () => {
    const w = await world();
    expect(ids(await listFeedback(w.admin, filters({ q: "FILE TYPE" })))).toEqual([w.c3.id]);
    expect(ids(await listFeedback(w.admin, filters({ q: "checkout" })))).toEqual([w.c4.id]);
    expect(ids(await listFeedback(w.admin, filters({ q: "eScApE tHe html" })))).toEqual([w.c1.id]);
    expect(ids(await listFeedback(w.admin, filters({ q: "LOGIN FORM" })))).toEqual([w.c1.id, w.c2.id].sort());
  });

  it("paginates and clamps a too-high page to the last page", async () => {
    const w = await world();
    const p1 = await listFeedback(w.admin, filters({ pageSize: 10 }));
    expect(p1).toMatchObject({ total: 4, page: 1, pageCount: 1 });

    // 25 extra comments -> 29 total -> 3 pages of 10
    const pr = await makePullRequest(w.alpha.id, w.devB.id);
    for (let i = 0; i < 25; i++) await makeComment(pr.id, w.reviewerA.id, w.testing.id);
    const p2 = await listFeedback(w.admin, filters({ pageSize: 10, page: 2 }));
    expect(p2).toMatchObject({ total: 29, page: 2, pageCount: 3 });
    expect(p2.items).toHaveLength(10);
    const p9 = await listFeedback(w.admin, filters({ pageSize: 10, page: 9 }));
    expect(p9).toMatchObject({ page: 3, pageCount: 3 });
    expect(p9.items).toHaveLength(9);
    const all = new Set([...(await listFeedback(w.admin, filters({ pageSize: 10, page: 1 }))).items, ...p2.items, ...p9.items].map((i) => i.id));
    expect(all.size).toBe(29); // no duplicates or gaps across pages
  });

  it("an empty result has pageCount 1 and no items", async () => {
    const w = await world();
    expect(await listFeedback(w.admin, filters({ q: "nothing matches this" }))).toMatchObject({
      items: [],
      total: 0,
      page: 1,
      pageCount: 1,
    });
  });
});

describe("listFeedback role scoping", () => {
  it("a reviewer sees only comments in their own projects", async () => {
    const w = await world();
    expect(ids(await listFeedback(w.reviewerA, filters()))).toEqual([w.c1.id, w.c2.id, w.c4.id].sort());
    expect(ids(await listFeedback(w.reviewerB, filters()))).toEqual([w.c3.id]);
  });

  it("a reviewer cannot widen the scope with filters", async () => {
    const w = await world();
    expect((await listFeedback(w.reviewerA, filters({ projectId: w.beta.id }))).total).toBe(0);
    // devA's Beta feedback stays hidden from reviewerA even when filtering by devA
    expect(ids(await listFeedback(w.reviewerA, filters({ developerId: w.devA.id })))).toEqual([w.c1.id, w.c2.id].sort());
  });

  it("a developer only ever sees their own feedback, even if another developerId is sent", async () => {
    const w = await world();
    expect(ids(await listFeedback(w.devA, filters()))).toEqual([w.c1.id, w.c2.id, w.c3.id].sort());
    const tried = await listFeedback(w.devA, filters({ developerId: w.devB.id }));
    expect(ids(tried)).toEqual([w.c1.id, w.c2.id, w.c3.id].sort());
    expect(tried.filters.developerId).toBeUndefined();
    expect(ids(await listFeedback(w.devB, filters()))).toEqual([w.c4.id]);
  });

  it("never returns password hashes or emails", async () => {
    const w = await world();
    const json = JSON.stringify(await listFeedback(w.admin, filters()));
    expect(json).not.toContain("passwordHash");
    expect(json).not.toContain("@test.local");
  });
});

describe("filter options", () => {
  it("are limited to what each role can see", async () => {
    const w = await world();
    const admin = await getFeedbackFilterOptions(w.admin);
    expect(admin.projects.map((p) => p.name)).toEqual(["Alpha", "Beta"]);
    expect(admin.developers).toHaveLength(2);

    const reviewerB = await getFeedbackFilterOptions(w.reviewerB);
    expect(reviewerB.projects.map((p) => p.name)).toEqual(["Beta"]);
    expect(reviewerB.developers.map((d) => d.id)).toEqual([w.devA.id]);

    const dev = await getFeedbackFilterOptions(w.devB);
    expect(dev.developers).toEqual([]);
    expect(dev.projects.map((p) => p.name)).toEqual(["Alpha"]);
  });
});

describe("listFeedbackAction", () => {
  it("requires a logged-in user", async () => {
    await expect(listFeedbackAction({})).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("uses the session's user and falls back on bad input", async () => {
    const w = await world();
    setActor(w.devB);
    const result = await listFeedbackAction({ developerId: w.devA.id, status: "nonsense", page: "x" });
    expect(result.success && result.data.items.map((i) => i.id)).toEqual([w.c4.id]);
  });
});
