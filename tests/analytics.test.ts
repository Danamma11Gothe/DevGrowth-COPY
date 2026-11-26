import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeCategory, makeProject, makePullRequest, makeUser, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import {
  AWAITING_REVIEW_DEFINITION,
  getAdminDashboard,
  getDeveloperDashboard,
  getDeveloperMonthlyTrend,
  getReviewerDashboard,
  getTeamInsights,
  listRecurringIssues,
} from "@/services/analytics.service";

beforeEach(resetDb);

const NOW = new Date("2026-11-20T12:00:00Z");

/**
 * Alpha: reviewerA, Zoe (dev), Adam (dev).   Beta: reviewerB, Zoe.
 * Zoe: Null Safety in Alpha#1 + Alpha#2 + Beta#1 (recurring), Testing in Alpha#1 (N/A).
 * Adam: Null Safety in Alpha#3 + Alpha#4 (recurring, one DISPUTED), Security once.
 */
async function world() {
  const admin = await makeUser("ADMIN");
  const reviewerA = await makeUser("REVIEWER", "Rita");
  const reviewerB = await makeUser("REVIEWER", "Rob");
  const zoe = await makeUser("DEVELOPER", "Zoe");
  const adam = await makeUser("DEVELOPER", "Adam");
  const alpha = await makeProject("Alpha");
  const beta = await makeProject("Beta");
  for (const [p, u] of [[alpha, reviewerA], [alpha, zoe], [alpha, adam], [beta, reviewerB], [beta, zoe]] as const) {
    await addMember(p.id, u.id);
  }
  const nullSafety = await makeCategory("Null Safety");
  const testing = await makeCategory("Testing");
  const security = await makeCategory("Security");
  const naming = await makeCategory("Naming"); // never used

  const pr = async (projectId: string, devId: string, status: "OPEN" | "IN_REVIEW" | "CHANGES_REQUESTED" | "MERGED") => {
    const created = await makePullRequest(projectId, devId);
    return db.pullRequest.update({ where: { id: created.id }, data: { status } });
  };
  const zA1 = await pr(alpha.id, zoe.id, "OPEN");
  const zA2 = await pr(alpha.id, zoe.id, "IN_REVIEW");
  const zB1 = await pr(beta.id, zoe.id, "OPEN");
  const aA3 = await pr(alpha.id, adam.id, "CHANGES_REQUESTED");
  const aA4 = await pr(alpha.id, adam.id, "MERGED");

  const comment = (prId: string, reviewerId: string, categoryId: string, status: "OPEN" | "RESOLVED" | "DISPUTED" | "NOT_APPLICABLE", iso: string) =>
    db.reviewComment.create({ data: { pullRequestId: prId, reviewerId, categoryId, status, comment: "Feedback text", createdAt: new Date(iso) } });

  await comment(zA1.id, reviewerA.id, nullSafety.id, "OPEN", "2026-09-05T10:00:00Z");
  await comment(zA1.id, reviewerA.id, testing.id, "NOT_APPLICABLE", "2026-09-05T11:00:00Z");
  await comment(zA2.id, reviewerA.id, nullSafety.id, "RESOLVED", "2026-10-02T10:00:00Z");
  await comment(zB1.id, reviewerB.id, nullSafety.id, "OPEN", "2026-11-01T10:00:00Z");
  await comment(aA3.id, reviewerA.id, nullSafety.id, "DISPUTED", "2026-10-10T10:00:00Z");
  await comment(aA4.id, reviewerA.id, nullSafety.id, "RESOLVED", "2026-11-03T10:00:00Z");
  await comment(aA4.id, reviewerA.id, security.id, "OPEN", "2026-11-04T10:00:00Z");

  await db.learningResource.create({ data: { title: "Narrowing", url: "https://www.typescriptlang.org/docs/handbook/2/narrowing.html", categoryId: nullSafety.id } });
  return { admin, reviewerA, reviewerB, zoe, adam, alpha, beta, nullSafety, testing, security, naming };
}

/**
 * D1: fails if any array in `value` contains items that identify a developer
 * AND carry a numeric count — i.e. a ranking/leaderboard shape.
 */
function findRankingArrays(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) {
    const bad = value.some(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        Object.keys(item).some((k) => /^developer(Id)?$/.test(k)) &&
        Object.entries(item).some(([k, v]) => /count/i.test(k) && typeof v === "number")
    );
    return [...(bad ? [path] : []), ...value.flatMap((item, i) => findRankingArrays(item, `${path}[${i}]`))];
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.entries(value).flatMap(([k, v]) => findRankingArrays(v, `${path}.${k}`));
  }
  return [];
}

describe("no ranking in analytics shapes (D1)", () => {
  it("the ranking detector itself works", () => {
    expect(findRankingArrays({ list: [{ developerId: "d", feedbackCount: 3 }] })).toEqual(["$.list"]);
    expect(findRankingArrays({ list: [{ categoryName: "x", commentCount: 3 }] })).toEqual([]);
  });

  it("dashboards and team insights contain no per-developer ranking", async () => {
    const w = await world();
    for (const output of [
      await getAdminDashboard(w.admin, NOW),
      await getTeamInsights(w.admin, NOW),
      await getTeamInsights(w.reviewerA, NOW),
      await getReviewerDashboard(w.reviewerA),
      await getDeveloperDashboard(w.zoe, NOW),
    ]) {
      expect(findRankingArrays(output)).toEqual([]);
      // whole words only: the comment status "RESOLVED" is fine, a "solved"/"rank" label is not
      expect(JSON.stringify(output)).not.toMatch(/\b(rank|ranking|leaderboard|solved|isSolved)\b/i);
    }
  });

  it("team insights do not mention any developer at all", async () => {
    const w = await world();
    const json = JSON.stringify(await getTeamInsights(w.admin, NOW));
    for (const dev of [w.zoe, w.adam]) expect(json).not.toContain(dev.id);
    expect(json).not.toMatch(/Zoe|Adam/);
  });

  it("the recurring list is sorted alphabetically, never by amount of feedback", async () => {
    const w = await world();
    const { issues } = await listRecurringIssues(w.admin);
    // Zoe has 3 PRs, Adam 2 — Adam still comes first (alphabetical)
    expect(issues.map((i) => [i.category.name, i.developer.name, i.distinctPullRequestCount])).toEqual([
      ["Null Safety", "Adam", 2],
      ["Null Safety", "Zoe", 3],
    ]);
  });
});

describe("recurring issues list", () => {
  it("reuses the detection rules: N/A excluded, disputed flagged, latest occurrence, recommendations", async () => {
    const w = await world();
    const { issues, criteria, threshold } = await listRecurringIssues(w.admin);
    const adam = issues.find((i) => i.developer.id === w.adam.id)!;
    expect(adam).toMatchObject({ distinctPullRequestCount: 2, disputedCommentCount: 1, hasDisputedComments: true });
    expect(adam.latestOccurrence.toISOString()).toBe("2026-11-03T10:00:00.000Z");
    expect(adam.recommendations.map((r) => r.title)).toEqual(["Narrowing"]);
    expect(issues.some((i) => i.category.name === "Testing")).toBe(false); // the only Testing comment is N/A
    expect(threshold).toBe(2);
    expect(criteria).toMatch(/same category/);
  });

  it("is scoped: reviewer B (Beta only) sees nothing recurring; reviewer A sees only Alpha PRs", async () => {
    const w = await world();
    expect((await listRecurringIssues(w.reviewerB)).issues).toEqual([]);
    const a = await listRecurringIssues(w.reviewerA);
    const zoe = a.issues.find((i) => i.developer.id === w.zoe.id)!;
    expect(zoe.distinctPullRequestCount).toBe(2); // Beta PR excluded
    expect(zoe.matchedPullRequests.every((p) => p.projectId === w.alpha.id)).toBe(true);
  });

  it("a developer sees only their own recurring issues", async () => {
    const w = await world();
    const { issues } = await listRecurringIssues(w.zoe);
    expect(issues.map((i) => i.developer.id)).toEqual([w.zoe.id]);
    expect(issues[0]?.distinctPullRequestCount).toBe(3);
  });
});

describe("team insights", () => {
  it("admin: category counts, least frequent incl. unused categories, recurring counts, learning needs", async () => {
    const w = await world();
    const t = await getTeamInsights(w.admin, NOW);
    expect(t.scope).toBe("ALL_PROJECTS");
    expect(t.mostCommon[0]).toMatchObject({ categoryName: "Null Safety", distinctPullRequestCount: 5, commentCount: 5 });
    expect(t.mostCommon.map((c) => c.categoryName)).not.toContain("Testing"); // N/A only
    expect(t.leastFrequent.map((c) => c.categoryName)).toEqual(expect.arrayContaining(["Naming", "Testing"]));
    expect(t.recurring).toEqual({
      totalRecurringIssues: 2,
      developersWithRecurringFeedback: 2,
      byCategory: [{ categoryId: w.nullSafety.id, categoryName: "Null Safety", recurringIssueCount: 2 }],
    });
    expect(t.learningNeeds).toEqual([expect.objectContaining({ categoryName: "Null Safety", recurringIssueCount: 2, resourceCount: 1 })]);
  });

  it("monthly trend counts distinct PRs per month for the last 6 months (zeros included)", async () => {
    const w = await world();
    const t = await getTeamInsights(w.admin, NOW);
    expect(t.monthlyTrend.map((p) => [p.month, p.distinctPullRequestCount])).toEqual([
      ["2026-06", 0],
      ["2026-07", 0],
      ["2026-08", 0],
      ["2026-09", 1],
      ["2026-10", 2],
      ["2026-11", 2],
    ]);
  });

  it("reviewers see only their projects; developers are not allowed", async () => {
    const w = await world();
    const b = await getTeamInsights(w.reviewerB, NOW);
    expect(b.scope).toBe("YOUR_PROJECTS");
    expect(b.mostCommon).toEqual([expect.objectContaining({ categoryName: "Null Safety", distinctPullRequestCount: 1 })]);
    await expect(getTeamInsights(w.zoe, NOW)).rejects.toThrow("Team insights are for admins and reviewers.");
  });
});

describe("developer monthly trend (profile chart)", () => {
  it("is scoped to what the viewer may see", async () => {
    const w = await world();
    const total = (points: { distinctPullRequestCount: number }[]) => points.reduce((s, p) => s + p.distinctPullRequestCount, 0);
    expect(total(await getDeveloperMonthlyTrend(w.zoe, w.zoe.id, NOW))).toBe(3); // own: all 3 PRs
    expect(total(await getDeveloperMonthlyTrend(w.reviewerA, w.zoe.id, NOW))).toBe(2); // Alpha only (Testing N/A excluded)
    await expect(getDeveloperMonthlyTrend(w.adam, w.zoe.id, NOW)).rejects.toThrow("User was not found.");
  });
});

describe("dashboards", () => {
  it("admin totals come from the whole database", async () => {
    const w = await world();
    const d = await getAdminDashboard(w.admin, NOW);
    expect(d.totals).toEqual({ projects: 2, developers: 2, reviewers: 2, pullRequests: 5, reviewComments: 7, recurringCategories: 1 });
    expect(d.recentPullRequests).toHaveLength(5);
    expect(d.recentComments[0]?.createdAt.toISOString()).toBe("2026-11-04T10:00:00.000Z");
    await expect(getAdminDashboard(w.reviewerA, NOW)).rejects.toThrow(/Only admins/);
  });

  it("developer totals only count the developer's own data", async () => {
    const w = await world();
    const d = await getDeveloperDashboard(w.adam, NOW);
    expect(d.totals).toEqual({ pullRequests: 2, reviewComments: 3, openFeedback: 1, resolvedFeedback: 1, recurringCategories: 1 });
    expect(d.recentFeedback.every((c) => [w.alpha.name].includes(c.pullRequest.project.name))).toBe(true);
    expect(d.recommendations.map((r) => r.categoryName)).toEqual(["Null Safety"]);
    await expect(getDeveloperDashboard(w.reviewerA, NOW)).rejects.toThrow(/for developers/);
  });

  it("reviewer: awaiting review = OPEN or IN_REVIEW PRs in the reviewer's projects only (D5)", async () => {
    const w = await world();
    const a = await getReviewerDashboard(w.reviewerA);
    // Alpha: Zoe OPEN, Zoe IN_REVIEW, Adam CHANGES_REQUESTED (no), Adam MERGED (no). Beta excluded.
    expect(a.totals.awaitingReview).toBe(2);
    expect(a.awaitingReview.every((pr) => ["OPEN", "IN_REVIEW"].includes(pr.status))).toBe(true);
    expect(a.awaitingReview.every((pr) => pr.project.id === w.alpha.id)).toBe(true);
    expect(a.awaitingReviewDefinition).toBe(AWAITING_REVIEW_DEFINITION);
    expect(a.totals).toMatchObject({ assignedProjects: 1, commentsSubmitted: 6, openFeedback: 2, resolvedFeedback: 2 });

    const b = await getReviewerDashboard(w.reviewerB);
    expect(b.totals).toMatchObject({ assignedProjects: 1, awaitingReview: 1, commentsSubmitted: 1, openFeedback: 1 });
    await expect(getReviewerDashboard(w.admin)).rejects.toThrow(/for reviewers/);
  });
});
