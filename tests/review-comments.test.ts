import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makeCategory, makeComment, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { createReviewCommentSchema } from "@/validations/review-comment.schema";
import {
  changeReviewCommentStatus,
  createReviewComment,
  deleteReviewComment,
  updateReviewComment,
} from "@/services/review-comment.service";
import {
  createReviewCommentAction,
  disputeReviewCommentAction,
  resolveReviewCommentAction,
} from "@/actions/review-comment.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

/** World + one PR owned by `dev`. */
async function setup() {
  const world = await makeWorld();
  const pr = await makePullRequest(world.project.id, world.dev.id);
  const input = (categoryId = world.category.id) =>
    createReviewCommentSchema.parse({ pullRequestId: pr.id, categoryId, comment: "Handle the null case." });
  return { ...world, pr, input };
}

describe("review comment validation", () => {
  it("defaults severity to MEDIUM and trims the comment", () => {
    expect(
      createReviewCommentSchema.parse({ pullRequestId: "p", categoryId: "c", comment: "  Please fix  " })
    ).toEqual({ pullRequestId: "p", categoryId: "c", comment: "Please fix", severity: "MEDIUM" });
  });

  it("rejects empty and too-short comments", () => {
    const empty = createReviewCommentSchema.safeParse({ pullRequestId: "p", categoryId: "c", comment: "   " });
    expect(empty.error?.issues[0]?.message).toBe("Comment is required.");
    const short = createReviewCommentSchema.safeParse({ pullRequestId: "p", categoryId: "c", comment: "ok" });
    expect(short.error?.issues[0]?.message).toBe("Comment must be at least 5 characters.");
  });
});

describe("adding review comments", () => {
  it("a project reviewer adds a comment; reviewerId comes from the actor", async () => {
    const { reviewer, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    expect(comment.reviewer.id).toBe(reviewer.id);
    expect(comment.status).toBe("OPEN");
  });

  it("writes a MISTAKE_FLAGGED history row with the pullRequestId", async () => {
    const { reviewer, dev, pr, category, input } = await setup();
    await createReviewComment(reviewer, input());
    const history = await db.progressHistory.findMany();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      developerId: dev.id,
      categoryId: category.id,
      eventType: "MISTAKE_FLAGGED",
      pullRequestId: pr.id,
    });
  });

  it("returns the recurring analysis together with the saved comment", async () => {
    const { reviewer, input } = await setup();
    const { analysis } = await createReviewComment(reviewer, input());
    expect(analysis).toMatchObject({ distinctPullRequestCount: 1, totalCommentCount: 1, isRecurring: false });
  });

  it("reviewers outside the project and developers cannot add comments", async () => {
    const { outsiderReviewer, dev, input } = await setup();
    // outsider cannot see the PR -> 404; the PR's developer can see it but cannot comment -> forbidden
    await expect(createReviewComment(outsiderReviewer, input())).rejects.toThrow("Pull request was not found.");
    await expect(createReviewComment(dev, input())).rejects.toThrow(/reviewers on this project/);
  });

  it("an admin can add a comment without being a member", async () => {
    const { admin, input } = await setup();
    await expect(createReviewComment(admin, input())).resolves.toBeTruthy();
  });

  it("an unknown category or PR is rejected and nothing is written", async () => {
    const { reviewer, input } = await setup();
    await expect(createReviewComment(reviewer, input("missing"))).rejects.toThrow("Choose a valid category.");
    await expect(createReviewComment(reviewer, { ...input(), pullRequestId: "missing" })).rejects.toThrow(
      "Pull request was not found."
    );
    expect(await db.reviewComment.count()).toBe(0);
    expect(await db.progressHistory.count()).toBe(0);
  });
});

describe("editing and deleting comments", () => {
  it("the author can edit; another reviewer on the project cannot", async () => {
    const { reviewer, project, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    const second = await makeUser("REVIEWER");
    await db.projectMember.create({ data: { projectId: project.id, userId: second.id } });

    const edit = { id: comment.id, categoryId: comment.category.id, comment: "Updated text", severity: "HIGH" as const };
    const { comment: updated } = await updateReviewComment(reviewer, edit);
    expect(updated).toMatchObject({ comment: "Updated text", severity: "HIGH" });
    await expect(updateReviewComment(second, edit)).rejects.toThrow("You can only edit or delete your own review comments.");
  });

  it("changing the category moves the history event and re-analyses the new category", async () => {
    const { reviewer, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    const newCategory = await makeCategory("Security");
    const { analysis } = await updateReviewComment(reviewer, {
      id: comment.id,
      categoryId: newCategory.id,
      comment: "Updated text",
      severity: "LOW",
    });
    expect(analysis.categoryId).toBe(newCategory.id);
    const history = await db.progressHistory.findFirstOrThrow();
    expect(history.categoryId).toBe(newCategory.id);
  });

  it("editing a missing comment returns 'not found'", async () => {
    const { admin, category } = await setup();
    await expect(
      updateReviewComment(admin, { id: "missing", categoryId: category.id, comment: "Hello there", severity: "LOW" })
    ).rejects.toThrow("Review comment was not found.");
  });

  it("delete removes the comment and its flagged event; the developer cannot delete", async () => {
    const { reviewer, dev, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    await expect(deleteReviewComment(dev, comment.id)).rejects.toThrow(/only edit or delete your own/);
    await deleteReviewComment(reviewer, comment.id);
    expect(await db.reviewComment.count()).toBe(0);
    expect(await db.progressHistory.count()).toBe(0);
  });

  it("a category used by comments cannot be deleted (onDelete: Restrict -> P2003)", async () => {
    const { reviewer, category, input } = await setup();
    await createReviewComment(reviewer, input());
    await expect(db.mistakeCategory.delete({ where: { id: category.id } })).rejects.toMatchObject({ code: "P2003" });
  });
});

describe("status changes (service)", () => {
  it("reviewer resolves: status updated and MISTAKE_RESOLVED history written", async () => {
    const { reviewer, pr, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    const { comment: resolved } = await changeReviewCommentStatus(reviewer, { id: comment.id, status: "RESOLVED" });
    expect(resolved.status).toBe("RESOLVED");
    const events = await db.progressHistory.findMany({ orderBy: { createdAt: "asc" } });
    expect(events.map((e) => e.eventType)).toEqual(["MISTAKE_FLAGGED", "MISTAKE_RESOLVED"]);
    expect(events[1]?.pullRequestId).toBe(pr.id);
  });

  it("the PR's developer can dispute; another developer cannot", async () => {
    const { reviewer, dev, otherDev, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    await expect(changeReviewCommentStatus(otherDev, { id: comment.id, status: "DISPUTED" })).rejects.toThrow(
      "Review comment was not found."
    );
    const { comment: disputed } = await changeReviewCommentStatus(dev, { id: comment.id, status: "DISPUTED" });
    expect(disputed.status).toBe("DISPUTED");
  });

  it("the developer cannot resolve or mark N/A their own comment", async () => {
    const { reviewer, dev, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    for (const status of ["RESOLVED", "NOT_APPLICABLE"] as const) {
      await expect(changeReviewCommentStatus(dev, { id: comment.id, status })).rejects.toThrow(/not allowed/);
    }
  });

  it("a reviewer can settle a dispute by resolving, accepting (N/A) or re-opening", async () => {
    const { reviewer, dev, pr, category } = await setup();
    for (const target of ["RESOLVED", "NOT_APPLICABLE", "OPEN"] as const) {
      const c = await makeComment(pr.id, reviewer.id, category.id);
      await changeReviewCommentStatus(dev, { id: c.id, status: "DISPUTED" });
      const { comment } = await changeReviewCommentStatus(reviewer, { id: c.id, status: target });
      expect(comment.status).toBe(target);
    }
  });

  it("forbidden transitions are refused with a reason", async () => {
    const { reviewer, dev, pr, category } = await setup();
    const resolved = await makeComment(pr.id, reviewer.id, category.id, { status: "RESOLVED" });
    await expect(changeReviewCommentStatus(dev, { id: resolved.id, status: "DISPUTED" })).rejects.toThrow(
      'A comment cannot move from "Resolved" to "Disputed".'
    );
    await expect(changeReviewCommentStatus(reviewer, { id: resolved.id, status: "RESOLVED" })).rejects.toThrow(
      'The comment is already "Resolved".'
    );
  });

  it("a reviewer outside the project cannot change status", async () => {
    const { reviewer, outsiderReviewer, input } = await setup();
    const { comment } = await createReviewComment(reviewer, input());
    await expect(
      changeReviewCommentStatus(outsiderReviewer, { id: comment.id, status: "RESOLVED" })
    ).rejects.toThrow("Review comment was not found.");
  });
});

describe("review comment actions", () => {
  it("developers are blocked from creating comments at the guard", async () => {
    const { dev, input } = await setup();
    setActor(dev);
    await expect(createReviewCommentAction(input())).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("dispute/resolve actions run the transition table", async () => {
    const { reviewer, dev, input } = await setup();
    setActor(reviewer);
    const created = await createReviewCommentAction(input());
    if (!created.success) throw new Error(created.error);
    const id = created.data.comment.id;

    setActor(dev);
    expect((await disputeReviewCommentAction({ id })).success).toBe(true);
    await expect(resolveReviewCommentAction({ id })).rejects.toThrow(/NEXT_REDIRECT/); // developers cannot resolve

    setActor(reviewer);
    const resolved = await resolveReviewCommentAction({ id });
    expect(resolved.success && resolved.data.comment.status).toBe("RESOLVED");
    expect(await resolveReviewCommentAction({ id })).toEqual({
      success: false,
      error: 'The comment is already "Resolved".',
    });
  });

  it("a client cannot set reviewerId", async () => {
    const { reviewer, dev, input } = await setup();
    setActor(reviewer);
    const result = await createReviewCommentAction({ ...input(), reviewerId: dev.id });
    expect(result.success && result.data.comment.reviewer.id).toBe(reviewer.id);
  });
});
