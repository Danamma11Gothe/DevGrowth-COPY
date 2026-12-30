import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import {
  getCommentGithubSkipReason,
  GITHUB_COMMENT_SKIP_REASONS,
  syncReviewCommentToGithub,
  type GithubCommentSyncOutcome,
} from "@/services/github-sync.service";
import {
  canReadPullRequest,
  isAdmin,
  isProjectMember,
  pullRequestScope,
  type DbClient,
} from "@/authorization/policies";
import type { CommentStatus, GithubSyncStatus } from "@prisma/client";
import {
  allowedTransitions,
  checkStatusTransition,
  type StatusChanger,
} from "@/services/comment-status";
import {
  analyzeRecurringFeedback,
  type RecurringFeedbackResult,
} from "@/services/feedback-analysis.service";
import type {
  ChangeCommentStatusInput,
  CreateReviewCommentInput,
  UpdateReviewCommentInput,
} from "@/validations/review-comment.schema";

/**
 * Review comments
 * ---------------
 * add:     ADMIN, or a REVIEWER who is a member of the PR's project.
 *          reviewerId is always the logged-in user.
 * edit:    ADMIN, or the REVIEWER who wrote it (and is still a project member).
 * delete:  same as edit.
 * status:  see the transition table in comment-status.ts.
 * GitHub:  a NEW comment on a PR that is on GitHub is also posted there, AFTER
 *          the transaction below (github-sync.service.ts). Retry: same as edit.
 *
 * Every save runs in ONE transaction:
 *   save comment -> write ProgressHistory -> recurring-feedback analysis
 * so the analysis always sees the comment that was just saved, and nothing is
 * half-written if a step fails.
 */

const commentSelect = {
  id: true,
  comment: true,
  severity: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true } },
  reviewer: { select: { id: true, name: true } },
  pullRequest: {
    select: { id: true, number: true, title: true, projectId: true, developerId: true },
  },
} satisfies Prisma.ReviewCommentSelect;

export type ReviewCommentView = Prisma.ReviewCommentGetPayload<{ select: typeof commentSelect }>;

export type SavedReviewComment = {
  comment: ReviewCommentView;
  /** Recurring-feedback analysis for the PR's developer in the comment's category. */
  analysis: RecurringFeedbackResult;
};

async function assertCategoryExists(client: DbClient, categoryId: string): Promise<void> {
  const category = await client.mistakeCategory.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });
  if (!category) throw badRequest("Choose a valid category.");
}

async function loadComment(client: DbClient, id: string) {
  const comment = await client.reviewComment.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      categoryId: true,
      reviewerId: true,
      pullRequest: { select: { id: true, projectId: true, developerId: true } },
    },
  });
  if (!comment) throw notFound("Review comment");
  return comment;
}

/** Can the actor write/edit review comments on PRs of this project? */
async function isReviewerFor(client: DbClient, actor: Actor, projectId: string): Promise<boolean> {
  return actor.role === "REVIEWER" && (await isProjectMember(client, projectId, actor.id));
}

export async function createReviewComment(
  actor: Actor,
  data: CreateReviewCommentInput
): Promise<SavedReviewComment> {
  return db.$transaction(async (tx) => {
    const pr = await tx.pullRequest.findUnique({
      where: { id: data.pullRequestId },
      select: { id: true, projectId: true, developerId: true },
    });
    if (!pr || !(await canReadPullRequest(tx, actor, pr))) throw notFound("Pull request");
    if (!isAdmin(actor) && !(await isReviewerFor(tx, actor, pr.projectId))) {
      throw forbidden("Only admins and reviewers on this project can add review comments.");
    }
    await assertCategoryExists(tx, data.categoryId);

    // 1. Save the comment
    const comment = await tx.reviewComment.create({
      data: { ...data, reviewerId: actor.id },
      select: commentSelect,
    });

    // 2. Record the event in the developer's progress history
    await tx.progressHistory.create({
      data: {
        developerId: pr.developerId,
        categoryId: data.categoryId,
        eventType: "MISTAKE_FLAGGED",
        pullRequestId: pr.id,
        createdAt: comment.createdAt,
      },
    });

    // 3. Recurring-feedback analysis (sees the new comment: same transaction)
    const analysis = await analyzeRecurringFeedback(
      tx,
      pr.developerId,
      data.categoryId,
      pullRequestScope(actor)
    );
    return { comment, analysis };
  });
}

export type CreatedReviewComment = SavedReviewComment & { github: GithubCommentSyncOutcome };

/**
 * Creates the comment (unchanged transaction above: comment + progress history
 * + recurring analysis), THEN posts it to the PR on GitHub if that PR is
 * synced. The GitHub step never throws, so it can never undo or fail the
 * DevGrowth comment; its outcome is returned for the UI.
 */
export async function createReviewCommentWithGithubSync(
  actor: Actor,
  data: CreateReviewCommentInput
): Promise<CreatedReviewComment> {
  const saved = await createReviewComment(actor, data);
  const github = await syncReviewCommentToGithub(saved.comment.id);
  return { ...saved, github };
}

/**
 * Retry posting a comment to GitHub: ADMIN or the reviewer who wrote it (same
 * check as editing), only while the comment is not on GitHub yet and its PR is.
 */
export async function retryGithubCommentSync(actor: Actor, id: string): Promise<GithubCommentSyncOutcome> {
  await assertCanEditComment(db, actor, await loadComment(db, id));
  const comment = await db.reviewComment.findUnique({
    where: { id },
    select: {
      githubCommentId: true,
      githubSyncStatus: true,
      pullRequest: {
        select: { githubSyncStatus: true, githubPrNumber: true, project: { select: { repositoryUrl: true } } },
      },
    },
  });
  if (!comment) throw notFound("Review comment");
  const reason = getCommentGithubSkipReason(comment);
  if (reason === GITHUB_COMMENT_SKIP_REASONS.alreadySynced) throw conflict(reason);
  if (reason) throw badRequest(reason);
  return syncReviewCommentToGithub(id);
}

/** ADMIN, or the author who is still a reviewer on the project. */
async function assertCanEditComment(
  client: DbClient,
  actor: Actor,
  comment: Awaited<ReturnType<typeof loadComment>>
): Promise<void> {
  if (isAdmin(actor)) return;
  if (!(await canReadPullRequest(client, actor, comment.pullRequest))) {
    throw notFound("Review comment");
  }
  if (comment.reviewerId === actor.id && (await isReviewerFor(client, actor, comment.pullRequest.projectId))) {
    return;
  }
  throw forbidden("You can only edit or delete your own review comments.");
}

export async function updateReviewComment(
  actor: Actor,
  { id, ...data }: UpdateReviewCommentInput
): Promise<SavedReviewComment> {
  return db.$transaction(async (tx) => {
    const existing = await loadComment(tx, id);
    await assertCanEditComment(tx, actor, existing);
    await assertCategoryExists(tx, data.categoryId);

    const comment = await tx.reviewComment.update({
      where: { id },
      data,
      select: commentSelect,
    });

    // ProgressHistory has no link to a single comment, so when the category
    // changes we move ONE matching "flagged" event to the new category.
    if (existing.categoryId !== data.categoryId) {
      const event = await tx.progressHistory.findFirst({
        where: {
          developerId: existing.pullRequest.developerId,
          categoryId: existing.categoryId,
          pullRequestId: existing.pullRequest.id,
          eventType: "MISTAKE_FLAGGED",
        },
        select: { id: true },
        orderBy: { createdAt: "asc" },
      });
      if (event) {
        await tx.progressHistory.update({
          where: { id: event.id },
          data: { categoryId: data.categoryId },
        });
      }
    }

    const analysis = await analyzeRecurringFeedback(
      tx,
      existing.pullRequest.developerId,
      data.categoryId,
      pullRequestScope(actor)
    );
    return { comment, analysis };
  });
}

/** Which roles from the transition table does this actor have for this comment? */
async function statusChangersFor(
  client: DbClient,
  actor: Actor,
  pr: { projectId: string; developerId: string }
): Promise<StatusChanger[]> {
  const changers: StatusChanger[] = [];
  if (isAdmin(actor)) changers.push("ADMIN");
  if (await isReviewerFor(client, actor, pr.projectId)) changers.push("PROJECT_REVIEWER");
  if (actor.role === "DEVELOPER" && actor.id === pr.developerId) changers.push("PR_DEVELOPER");
  return changers;
}

export async function changeReviewCommentStatus(
  actor: Actor,
  { id, status }: ChangeCommentStatusInput
): Promise<SavedReviewComment> {
  return db.$transaction(async (tx) => {
    const existing = await loadComment(tx, id);
    const changers = await statusChangersFor(tx, actor, existing.pullRequest);
    if (changers.length === 0) {
      // No relation to this comment at all: do not confirm that it exists.
      throw notFound("Review comment");
    }

    const check = checkStatusTransition(existing.status, status, changers);
    if (!check.allowed) throw forbidden(check.reason);

    const comment = await tx.reviewComment.update({
      where: { id },
      data: { status },
      select: commentSelect,
    });

    if (status === "RESOLVED") {
      await tx.progressHistory.create({
        data: {
          developerId: existing.pullRequest.developerId,
          categoryId: existing.categoryId,
          eventType: "MISTAKE_RESOLVED",
          pullRequestId: existing.pullRequest.id,
        },
      });
    }

    const analysis = await analyzeRecurringFeedback(
      tx,
      existing.pullRequest.developerId,
      existing.categoryId,
      pullRequestScope(actor)
    );
    return { comment, analysis };
  });
}

export type ReviewThreadComment = ReviewCommentView & {
  /** Statuses the current user may move this comment to (from the transition table). */
  allowedStatuses: CommentStatus[];
  /** The current user may edit the text/category/severity (also: may retry the GitHub post). */
  canEdit: boolean;
  /** GitHub copy of this comment (only meaningful when the PR is on GitHub). */
  githubSyncStatus: GithubSyncStatus;
  githubCommentUrl: string | null;
  githubSyncError: string | null;
};

export type ReviewThread = {
  pullRequestId: string;
  /** The current user may add comments (admin, or a reviewer on the project). */
  canComment: boolean;
  /** The PR is on GitHub, so comments show their GitHub state. */
  pullRequestOnGithub: boolean;
  comments: ReviewThreadComment[];
};

/**
 * All comments of one PR, with per-comment permissions for the current user.
 * The UI uses these flags to show ONLY the buttons the user may press; the
 * server actions still re-check everything.
 */
export async function getReviewThread(actor: Actor, pullRequestId: string): Promise<ReviewThread> {
  const pr = await db.pullRequest.findUnique({
    where: { id: pullRequestId },
    select: { id: true, projectId: true, developerId: true, githubSyncStatus: true, githubPrNumber: true },
  });
  if (!pr || !(await canReadPullRequest(db, actor, pr))) throw notFound("Pull request");

  const [changers, comments] = await Promise.all([
    statusChangersFor(db, actor, pr),
    db.reviewComment.findMany({
      where: { pullRequestId },
      select: {
        ...commentSelect,
        reviewerId: true,
        githubSyncStatus: true,
        githubCommentUrl: true,
        githubSyncError: true,
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const isProjectReviewer = changers.includes("PROJECT_REVIEWER");

  return {
    pullRequestId,
    canComment: isAdmin(actor) || isProjectReviewer,
    pullRequestOnGithub: pr.githubSyncStatus === "SYNCED" && pr.githubPrNumber !== null,
    comments: comments.map(({ reviewerId, ...comment }) => ({
      ...comment,
      allowedStatuses: allowedTransitions(comment.status, changers),
      canEdit: isAdmin(actor) || (isProjectReviewer && reviewerId === actor.id),
    })),
  };
}

export async function deleteReviewComment(
  actor: Actor,
  id: string
): Promise<{ id: string; pullRequestId: string }> {
  return db.$transaction(async (tx) => {
    const existing = await loadComment(tx, id);
    await assertCanEditComment(tx, actor, existing);
    await tx.reviewComment.delete({ where: { id } });

    // Remove one matching "flagged" event so history stays consistent.
    const event = await tx.progressHistory.findFirst({
      where: {
        developerId: existing.pullRequest.developerId,
        categoryId: existing.categoryId,
        pullRequestId: existing.pullRequest.id,
        eventType: "MISTAKE_FLAGGED",
      },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    });
    if (event) await tx.progressHistory.delete({ where: { id: event.id } });
    return { id, pullRequestId: existing.pullRequest.id };
  });
}
