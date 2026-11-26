"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Severity } from "@prisma/client";
import { z } from "zod";
import { updateReviewCommentSchema } from "@/validations/review-comment.schema";
import { SEVERITIES } from "@/validations/enums";
import { updateReviewCommentAction } from "@/actions/review-comment.actions";
import type { SavedReviewComment } from "@/services/review-comment.service";
import { humanize } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

const formSchema = updateReviewCommentSchema.omit({ id: true });
type FormValues = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

/** Inline editor for a comment (its author or an admin). */
export function EditReviewCommentForm({
  comment,
  categories,
  onSaved,
  onCancel,
}: {
  comment: { id: string; comment: string; severity: Severity; category: { id: string } };
  categories: { id: string; name: string }[];
  onSaved?: (saved: SavedReviewComment) => void;
  onCancel?: () => void;
}) {
  const prefix = `edit-${comment.id}`;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: { categoryId: comment.category.id, comment: comment.comment, severity: comment.severity },
  });

  async function onSubmit(values: FormOutput) {
    const result = await updateReviewCommentAction({ ...values, id: comment.id });
    if (!result.success) {
      applyServerErrors(setError, result, ["categoryId", "comment", "severity"]);
      return;
    }
    onSaved?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${prefix}-category`} label="Category" error={errors.categoryId?.message}>
          <Select {...describedBy(`${prefix}-category`, errors.categoryId?.message)} {...register("categoryId")}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={`${prefix}-severity`} label="Severity" error={errors.severity?.message}>
          <Select {...describedBy(`${prefix}-severity`, errors.severity?.message)} {...register("severity")}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField id={`${prefix}-text`} label="Comment" error={errors.comment?.message}>
        <Textarea rows={3} {...describedBy(`${prefix}-text`, errors.comment?.message)} {...register("comment")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={isSubmitting}>
          Save
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
