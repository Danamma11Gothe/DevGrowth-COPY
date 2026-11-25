"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createReviewCommentSchema,
  type CreateReviewCommentFormValues,
  type CreateReviewCommentInput,
} from "@/validations/review-comment.schema";
import { SEVERITIES } from "@/validations/enums";
import { createReviewCommentAction } from "@/actions/review-comment.actions";
import type { SavedReviewComment } from "@/services/review-comment.service";
import {
  applyServerErrors,
  FormField,
  FormMessage,
  inputClass,
  SubmitButton,
} from "@/components/ui/form-controls";

type CategoryOption = { id: string; name: string };

/**
 * Reviewer form for one pull request. After saving, it shows the result of
 * the recurring-feedback check (same CATEGORY across different PRs).
 */
export function AddReviewCommentForm({
  pullRequestId,
  categories,
  onSuccess,
}: {
  pullRequestId: string;
  categories: CategoryOption[];
  onSuccess?: (saved: SavedReviewComment) => void;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateReviewCommentFormValues, unknown, CreateReviewCommentInput>({
    resolver: zodResolver(createReviewCommentSchema),
    defaultValues: { pullRequestId, categoryId: "", comment: "", severity: "MEDIUM" },
  });

  async function onSubmit(values: CreateReviewCommentInput) {
    setSaved(null);
    const result = await createReviewCommentAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["categoryId", "comment", "severity"]);
      return;
    }
    const { analysis } = result.data;
    reset({ pullRequestId, categoryId: "", comment: "", severity: "MEDIUM" });
    setSaved(
      analysis.isRecurring
        ? `Comment saved. Recurring feedback: "${analysis.categoryName}" has now appeared in ${analysis.distinctPullRequestCount} different pull requests by this developer (same category, not necessarily the same mistake).`
        : "Comment saved."
    );
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <input type="hidden" {...register("pullRequestId")} />
      <FormField id="comment-category" label="Category" error={errors.categoryId?.message}>
        <select id="comment-category" className={inputClass} {...register("categoryId")}>
          <option value="">Choose a category…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </FormField>
      <FormField id="comment-severity" label="Severity" error={errors.severity?.message}>
        <select id="comment-severity" className={inputClass} {...register("severity")}>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s.toLowerCase()}
            </option>
          ))}
        </select>
      </FormField>
      <FormField id="comment-text" label="Comment" error={errors.comment?.message}>
        <textarea id="comment-text" rows={4} className={inputClass} {...register("comment")} />
      </FormField>
      <FormMessage type="error" message={errors.pullRequestId?.message ?? errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <SubmitButton pending={isSubmitting}>Add comment</SubmitButton>
    </form>
  );
}
