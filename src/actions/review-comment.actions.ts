"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import type { ActionResult } from "@/types/action-result";
import {
  changeCommentStatusSchema,
  createReviewCommentSchema,
  reviewCommentIdSchema,
  updateReviewCommentSchema,
} from "@/validations/review-comment.schema";
import {
  changeReviewCommentStatus,
  createReviewComment,
  deleteReviewComment,
  updateReviewComment,
  type SavedReviewComment,
} from "@/services/review-comment.service";

export async function createReviewCommentAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(createReviewCommentSchema, input, (data) => createReviewComment(actor, data));
}

export async function updateReviewCommentAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(updateReviewCommentSchema, input, (data) => updateReviewComment(actor, data));
}

export async function deleteReviewCommentAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(reviewCommentIdSchema, input, ({ id }) => deleteReviewComment(actor, id));
}

/** Generic status change; the transition table decides what is allowed. */
export async function changeReviewCommentStatusAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireUser();
  return handleAction(changeCommentStatusSchema, input, (data) =>
    changeReviewCommentStatus(actor, data)
  );
}

// Convenience actions with a fixed target status -------------------------

export async function resolveReviewCommentAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "RESOLVED" })
  );
}

export async function markReviewCommentNotApplicableAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "NOT_APPLICABLE" })
  );
}

export async function disputeReviewCommentAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "DEVELOPER"]);
  return handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "DISPUTED" })
  );
}

export async function reopenReviewCommentAction(
  input: unknown
): Promise<ActionResult<SavedReviewComment>> {
  const actor = await requireRole(["ADMIN", "REVIEWER"]);
  return handleAction(reviewCommentIdSchema, input, ({ id }) =>
    changeReviewCommentStatus(actor, { id, status: "OPEN" })
  );
}
