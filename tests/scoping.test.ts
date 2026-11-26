import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeCategory, makeComment, makeProject, makePullRequest, makeUser, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { pullRequestScope, projectScope } from "@/authorization/policies";
import { getUserProfile } from "@/services/developer.service";
import {
  getDeveloperFeedbackSummary,
  getDeveloperImprovementTrend,
  getDeveloperLearningRecommendations,
} from "@/services/feedback-analysis.service";
import { createReviewComment, updateReviewComment, deleteReviewComment } from "@/services/review-comment.service";
import { createReviewCommentSchema } from "@/validations/review-comment.schema";

beforeEach(resetDb);

/**
 * Developer works in Alpha AND Beta. The reviewer is only in Alpha.
 * Same category feedback: one PR in Alpha, one PR in Beta.
 * -> overall it is recurring (2 PRs), but the reviewer may only see Alpha (1 PR).
 */
async function twoProjectWorld() {
  const admin = await makeUser("ADMIN");
  const alphaReviewer = await makeUser("REVIEWER");
  const betaReviewer = await makeUser("REVIEWER");
  const dev = await makeUser("DEVELOPER");
  const alpha = await makeProject("Alpha");
  const beta = await makeProject("Beta");
  await addMember(alpha.id, alphaReviewer.id);
  await addMember(beta.id, betaReviewer.id);
  await addMember(alpha.id, dev.id);
  await addMember(beta.id, dev.id);
  const category = await makeCategory("Null Safety");
  const prAlpha = await makePullRequest(alpha.id, dev.id, { title: "Alpha PR" });
  const prBeta = await makePullRequest(beta.id, dev.id, { title: "Beta secret PR" });
  await makeComment(prAlpha.id, alphaReviewer.id, category.id);
  await makeComment(prBeta.id, betaReviewer.id, category.id);
  await db.learningResource.create({
    data: { title: "Narrowing", url: "https://www.typescriptlang.org/docs/handbook/2/narrowing.html", categoryId: category.id },
  });
  return { admin, alphaReviewer, betaReviewer, dev, alpha, beta, category, prAlpha, prBeta };
}

describe("scope helpers", () => {
  it("build the expected filters per role", async () => {
    const admin = { id: "a", role: "ADMIN" as const };
    const dev = { id: "d", role: "DEVELOPER" as const };
    const reviewer = { id: "r", role: "REVIEWER" as const };
    expect(pullRequestScope(admin)).toEqual({});
    expect(pullRequestScope(dev)).toEqual({ developerId: "d" });
    expect(pullRequestScope(reviewer)).toEqual({ project: { members: { some: { userId: "r" } } } });
    expect(projectScope(admin)).toEqual({});
    expect(projectScope(dev)).toEqual({ members: { some: { userId: "d" } } });
  });
});

describe("reviewer scoping of developer analytics (D1)", () => {
  it("admin and the developer see both projects: recurring", async () => {
    const { admin, dev, category } = await twoProjectWorld();
    for (const actor of [admin, dev]) {
      const summary = await getDeveloperFeedbackSummary(actor, dev.id);
      const row = summary.categories.find((c) => c.categoryId === category.id);
      expect(row?.distinctPullRequestCount).toBe(2);
      expect(row?.isRecurring).toBe(true);
    }
  });

  it("a reviewer only counts pull requests from their own projects", async () => {
    const { alphaReviewer, dev, category } = await twoProjectWorld();
    const summary = await getDeveloperFeedbackSummary(alphaReviewer, dev.id);
    const row = summary.categories.find((c) => c.categoryId === category.id);
    expect(row?.distinctPullRequestCount).toBe(1);
    expect(row?.isRecurring).toBe(false);
    expect(JSON.stringify(summary)).not.toContain("Beta secret PR");
  });

  it("trend and recommendations are scoped the same way", async () => {
    const { alphaReviewer, admin, dev } = await twoProjectWorld();
    const trend = await getDeveloperImprovementTrend(alphaReviewer, dev.id);
    const total = trend.series.flatMap((s) => s.points).reduce((sum, p) => sum + p.distinctPullRequestCount, 0);
    expect(total).toBe(1);

    expect((await getDeveloperLearningRecommendations(alphaReviewer, dev.id)).recommendations).toEqual([]);
    expect((await getDeveloperLearningRecommendations(admin, dev.id)).recommendations).toHaveLength(1);
  });

  it("the profile a reviewer sees lists only shared projects, PRs and feedback", async () => {
    const { alphaReviewer, dev, alpha } = await twoProjectWorld();
    const profile = await getUserProfile(alphaReviewer, dev.id);
    expect(profile.projects).toEqual([{ id: alpha.id, name: "Alpha" }]);
    expect(profile.pullRequestCount).toBe(1);
    expect(profile.feedbackHistory).toHaveLength(1);
    expect(JSON.stringify(profile)).not.toContain("Beta");
  });

  it("the developer's own profile shows everything of theirs", async () => {
    const { dev } = await twoProjectWorld();
    const profile = await getUserProfile(dev, dev.id);
    expect(profile.projects).toHaveLength(2);
    expect(profile.pullRequestCount).toBe(2);
  });

  it("the recurring result shown after saving a comment is scoped to the reviewer", async () => {
    const { alphaReviewer, admin, dev, category, alpha } = await twoProjectWorld();
    const pr = await makePullRequest(alpha.id, dev.id, { title: "Another Alpha PR" });
    const input = createReviewCommentSchema.parse({ pullRequestId: pr.id, categoryId: category.id, comment: "Null again" });

    const { analysis } = await createReviewComment(alphaReviewer, input);
    expect(analysis.distinctPullRequestCount).toBe(2); // two Alpha PRs, Beta excluded
    expect(analysis.matchedPullRequests.map((p) => p.title)).not.toContain("Beta secret PR");

    const adminView = await createReviewComment(admin, input);
    expect(adminView.analysis.distinctPullRequestCount).toBe(3);
  });

  it("a reviewer cannot touch comments in projects they are not in (404)", async () => {
    const { alphaReviewer, category, prBeta } = await twoProjectWorld();
    const betaComment = await db.reviewComment.findFirstOrThrow({ where: { pullRequestId: prBeta.id } });
    await expect(
      updateReviewComment(alphaReviewer, { id: betaComment.id, categoryId: category.id, comment: "Edited!", severity: "LOW" })
    ).rejects.toThrow("Review comment was not found.");
    await expect(deleteReviewComment(alphaReviewer, betaComment.id)).rejects.toThrow("Review comment was not found.");
  });

  it("a developer cannot see another developer in the same project (404)", async () => {
    const { dev, alpha } = await twoProjectWorld();
    const teammate = await makeUser("DEVELOPER");
    await addMember(alpha.id, teammate.id);
    await expect(getUserProfile(teammate, dev.id)).rejects.toThrow("User was not found.");
    await expect(getDeveloperFeedbackSummary(teammate, dev.id)).rejects.toThrow("User was not found.");
  });
});
