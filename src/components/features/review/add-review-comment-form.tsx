"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createReviewCommentSchema,
  type CreateReviewCommentFormValues,
  type CreateReviewCommentInput,
} from "@/validations/review-comment.schema";
import { SEVERITIES } from "@/validations/enums";
import { createReviewCommentAction } from "@/actions/review-comment.actions";
import type { CreatedReviewComment } from "@/services/review-comment.service";
import { humanize } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

type CategoryOption = { id: string; name: string };

/**
 * Reviewer/admin form for one pull request. reviewerId is NOT a field: the
 * server uses the logged-in user. The parent shows the recurring result.
 */
export function AddReviewCommentForm({
  pullRequestId,
  categories,
  onSaved,
}: {
  pullRequestId: string;
  categories: CategoryOption[];
  onSaved?: (saved: CreatedReviewComment) => void;
}) {
  const empty = { pullRequestId, categoryId: "", comment: "", severity: "MEDIUM" as const };
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateReviewCommentFormValues, unknown, CreateReviewCommentInput>({
    resolver: zodResolver(createReviewCommentSchema),
    defaultValues: empty,
  });

  async function onSubmit(values: CreateReviewCommentInput) {
    const result = await createReviewCommentAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["categoryId", "comment", "severity"]);
      return;
    }
    reset(empty);
    onSaved?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <input type="hidden" {...register("pullRequestId")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="comment-category" label="Category" error={errors.categoryId?.message}>
          <Select {...describedBy("comment-category", errors.categoryId?.message)} {...register("categoryId")}>
            <option value="">Choose a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="comment-severity" label="Severity" error={errors.severity?.message}>
          <Select {...describedBy("comment-severity", errors.severity?.message)} {...register("severity")}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField id="comment-text" label="Comment" error={errors.comment?.message}>
        <Textarea rows={4} {...describedBy("comment-text", errors.comment?.message)} {...register("comment")} />
      </FormField>
      <FormMessage type="error" message={errors.pullRequestId?.message ?? errors.root?.server?.message} />
      <Button type="submit" loading={isSubmitting}>
        Add comment
      </Button>
    </form>
  );
}
