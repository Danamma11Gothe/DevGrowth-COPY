import { z } from "zod";
import { COMMENT_STATUSES, SEVERITIES } from "@/validations/enums";
import { idField, requiredText } from "@/validations/common";

const commentText = requiredText("Comment", 2000).min(5, "Comment must be at least 5 characters.");

const severityField = z.enum(SEVERITIES, { error: "Choose a valid severity." });

/** reviewerId is NOT accepted from the client: it is always the logged-in user. */
export const createReviewCommentSchema = z.object({
  pullRequestId: idField("Pull request"),
  categoryId: idField("Category"),
  comment: commentText,
  severity: severityField.default("MEDIUM"),
});

export const updateReviewCommentSchema = z.object({
  id: idField("Comment"),
  categoryId: idField("Category"),
  comment: commentText,
  severity: severityField,
});

export const changeCommentStatusSchema = z.object({
  id: idField("Comment"),
  status: z.enum(COMMENT_STATUSES, { error: "Choose a valid status." }),
});

export const reviewCommentIdSchema = z.object({
  id: idField("Comment"),
});

export type CreateReviewCommentFormValues = z.input<typeof createReviewCommentSchema>;
export type CreateReviewCommentInput = z.output<typeof createReviewCommentSchema>;
export type UpdateReviewCommentInput = z.output<typeof updateReviewCommentSchema>;
export type ChangeCommentStatusInput = z.output<typeof changeCommentStatusSchema>;
