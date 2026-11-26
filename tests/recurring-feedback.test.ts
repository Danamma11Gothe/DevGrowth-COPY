import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeCategory, makeComment, makePullRequest, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { createReviewCommentSchema } from "@/validations/review-comment.schema";
import { createReviewComment } from "@/services/review-comment.service";
import {
  analyzeAllCategories,
  analyzeRecurringFeedback,
  getDeveloperFeedbackSummary,
  RECURRING_THRESHOLD,
} from "@/services/feedback-analysis.service";

beforeEach(resetDb);

describe("recurring feedback detection", () => {
  it("the first-ever comment is not recurring", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr = await makePullRequest(project.id, dev.id);
    const { analysis } = await createReviewComment(
      reviewer,
      createReviewCommentSchema.parse({ pullRequestId: pr.id, categoryId: category.id, comment: "First issue" })
    );
    expect(analysis).toMatchObject({
      developerId: dev.id,
      categoryId: category.id,
      distinctPullRequestCount: 1,
      totalCommentCount: 1,
      isRecurring: false,
      threshold: 2,
    });
  });

  it("multiple comments in ONE pull request count as one PR (not recurring)", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr = await makePullRequest(project.id, dev.id);
    await makeComment(pr.id, reviewer.id, category.id);
    await makeComment(pr.id, reviewer.id, category.id);
    await makeComment(pr.id, reviewer.id, category.id);

    const result = await analyzeRecurringFeedback(db, dev.id, category.id);
    expect(result.distinctPullRequestCount).toBe(1);
    expect(result.totalCommentCount).toBe(3);
    expect(result.isRecurring).toBe(false);
    expect(result.matchedPullRequests).toEqual([
      expect.objectContaining({ id: pr.id, number: pr.number, title: pr.title, commentCount: 3 }),
    ]);
  });

  it("the same category in 2 distinct pull requests IS recurring", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr1 = await makePullRequest(project.id, dev.id);
    const pr2 = await makePullRequest(project.id, dev.id);
    await makeComment(pr1.id, reviewer.id, category.id);

    const { analysis } = await createReviewComment(
      reviewer,
      createReviewCommentSchema.parse({ pullRequestId: pr2.id, categoryId: category.id, comment: "Again here" })
    );
    expect(analysis.distinctPullRequestCount).toBe(RECURRING_THRESHOLD);
    expect(analysis.isRecurring).toBe(true);
    expect(analysis.matchedPullRequests.map((p) => p.number)).toEqual([pr1.number, pr2.number]);
  });

  it("counts PRs across different projects of the same developer", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const other = await db.project.create({ data: { name: "Other project" } });
    await addMember(other.id, dev.id);
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id);
    await makeComment((await makePullRequest(other.id, dev.id)).id, reviewer.id, category.id);
    expect((await analyzeRecurringFeedback(db, dev.id, category.id)).isRecurring).toBe(true);
  });

  it("NOT_APPLICABLE comments are excluded from the count", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr1 = await makePullRequest(project.id, dev.id);
    const pr2 = await makePullRequest(project.id, dev.id);
    await makeComment(pr1.id, reviewer.id, category.id);
    await makeComment(pr2.id, reviewer.id, category.id, { status: "NOT_APPLICABLE" });

    const result = await analyzeRecurringFeedback(db, dev.id, category.id);
    expect(result.distinctPullRequestCount).toBe(1);
    expect(result.isRecurring).toBe(false);
  });

  it("DISPUTED comments are counted but flagged", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr1 = await makePullRequest(project.id, dev.id);
    const pr2 = await makePullRequest(project.id, dev.id);
    await makeComment(pr1.id, reviewer.id, category.id);
    await makeComment(pr2.id, reviewer.id, category.id, { status: "DISPUTED" });

    const result = await analyzeRecurringFeedback(db, dev.id, category.id);
    expect(result.isRecurring).toBe(true);
    expect(result.hasDisputedComments).toBe(true);
    expect(result.disputedCommentCount).toBe(1);
    expect(result.matchedPullRequests.find((p) => p.id === pr2.id)?.disputedCommentCount).toBe(1);
  });

  it("RESOLVED comments still count (the feedback was given)", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id, { status: "RESOLVED" });
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id, { status: "RESOLVED" });
    expect((await analyzeRecurringFeedback(db, dev.id, category.id)).isRecurring).toBe(true);
  });

  it("different developers are never mixed", async () => {
    const { reviewer, dev, otherDev, project, category } = await makeWorld();
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id);
    await makeComment((await makePullRequest(project.id, otherDev.id)).id, reviewer.id, category.id);

    expect((await analyzeRecurringFeedback(db, dev.id, category.id)).distinctPullRequestCount).toBe(1);
    expect((await analyzeRecurringFeedback(db, otherDev.id, category.id)).distinctPullRequestCount).toBe(1);
  });

  it("different categories are never mixed", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const security = await makeCategory("Security");
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id);
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, security.id);

    expect((await analyzeRecurringFeedback(db, dev.id, category.id)).isRecurring).toBe(false);
    expect((await analyzeRecurringFeedback(db, dev.id, security.id)).isRecurring).toBe(false);
  });

  it("criteria text speaks of 'same category', never 'same mistake'", async () => {
    const { dev, category } = await makeWorld();
    const { criteria } = await analyzeRecurringFeedback(db, dev.id, category.id);
    expect(criteria).toMatch(/same category/i);
    expect(criteria).not.toMatch(/same mistake/i);
  });

  it("analyzeAllCategories orders categories by distinct PR count", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const security = await makeCategory("Security");
    const prs = [await makePullRequest(project.id, dev.id), await makePullRequest(project.id, dev.id)];
    await makeComment(prs[0]!.id, reviewer.id, security.id);
    await makeComment(prs[1]!.id, reviewer.id, security.id);
    await makeComment(prs[0]!.id, reviewer.id, category.id);

    const all = await analyzeAllCategories(db, dev.id);
    expect(all.map((r) => [r.categoryName, r.distinctPullRequestCount, r.isRecurring])).toEqual([
      ["Security", 2, true],
      [category.name, 1, false],
    ]);
  });

  it("feedback summary is visible to the developer but not to other developers", async () => {
    const { dev, otherDev } = await makeWorld();
    await expect(getDeveloperFeedbackSummary(dev, dev.id)).resolves.toMatchObject({ recurringCategoryCount: 0 });
    await expect(getDeveloperFeedbackSummary(otherDev, dev.id)).rejects.toThrow("User was not found.");
  });
});
