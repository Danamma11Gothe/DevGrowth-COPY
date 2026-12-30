"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import { revalidateOnSuccess } from "@/lib/revalidate";
import type { ActionResult } from "@/types/action-result";
import {
  changeCommentStatusSchema,
  createReviewCommentSchema,
  reviewCommentIdSchema,
  updateReviewCommentSchema,
} from "@/validations/review-comment.schema";
import {
  changeReviewCommentStatus,
  createReviewCommentWithGithubSync,
  deleteReviewComment,
  getReviewThread,
  retryGithubCommentSync,
  updateReviewComment,
  type CreatedReviewComment,
  type ReviewThread,
  type SavedReviewComment,
} from "@/services/review-comment.service";
import type { GithubCommentSyncOutcome } from "@/services/github-sync.service";
import { z } from "zod";
import { idField } from "@/validations/common";

const reviewThreadSchema = z.object({ pullRequestId: idField("Pull request") });

/** Comments of one PR with the current user's permissions (read; used by TanStack Query). */
export async function getReviewThreadAction(input: unknown): Promise<ActionResult<ReviewThread>> {
  const actor = await requireUser();
  return handleAction(reviewThreadSchema, input, ({ pullRequestId }) => getReviewThread(actor, pullRequestId));
}

/** Pages that show review comments. reviewerId is never taken from the client. */
const commentPaths = (pullRequestId: string) => [
  `/pull-requests/${pullRequestId}`,
  "/pull-requests",
  "/feedback",
  "/review-feedback",
  "/developers",
];

const savedPaths = (saved: SavedReviewComment) => commentPaths(saved.comment.pullRequest.id);

export async function createReviewCommentAction(input: unknown): Promise<ActionResult<CreatedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  // Also posts the comment to the PR on GitHub when the PR is synced; `data.github` says how that went.
  const result = await handleAction(createReviewCommentSchema, input, (data) =>
    createReviewCommentWithGithubSync(actor, data)
  );
  return revalidateOnSuccess(result, savedPaths);
}

/** Retry posting a comment to GitHub (ADMIN or the comment's author; the service checks). */
export async function retryGithubCommentSyncAction(input: unknown): Promise<ActionResult<GithubCommentSyncOutcome>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(reviewCommentIdSchema, input, ({ id }) => retryGithubCommentSync(actor, id));
}

export async function updateReviewCommentAction(input: unknown): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  const result = await handleAction(updateReviewCommentSchema, input, (data) => updateReviewComment(actor, data));
  return revalidateOnSuccess(result, savedPaths);
}

export async function deleteReviewCommentAction(
  input: unknown
): Promise<ActionResult<{ id: string; pullRequestId: string }>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  const result = await handleAction(reviewCommentIdSchema, input, ({ id }) => deleteReviewComment(actor, id));
  return revalidateOnSuccess(result, (deleted) => commentPaths(deleted.pullRequestId));
}

/** Generic status change; the transition table decides what is allowed. */
export async function changeReviewCommentStatusAction(input: unknown): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireUser();
  const result = await handleAction(changeCommentStatusSchema, input, (data) => changeReviewCommentStatus(actor, data));
  return revalidateOnSuccess(result, savedPaths);
}

// Convenience actions with a fixed target status -------------------------

export async function resolveReviewCommentAction(input: unknown): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  const result = await handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "RESOLVED" })
  );
  return revalidateOnSuccess(result, savedPaths);
}

export async function markReviewCommentNotApplicableAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  const result = await handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "NOT_APPLICABLE" })
  );
  return revalidateOnSuccess(result, savedPaths);
}

export async function disputeReviewCommentAction(input: unknown): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "DEVELOPER"]);
  const result = await handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "DISPUTED" })
  );
  return revalidateOnSuccess(result, savedPaths);
}

export async function reopenReviewCommentAction(input: unknown): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  const result = await handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "OPEN" })
  );
  return revalidateOnSuccess(result, savedPaths);
}
