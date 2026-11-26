"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { PullRequestStatus } from "@prisma/client";
import { z } from "zod";
import { updatePullRequestSchema } from "@/validations/pull-request.schema";
import { PULL_REQUEST_STATUSES } from "@/validations/enums";
import { updatePullRequestAction } from "@/actions/pull-request.actions";
import { humanize } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

// The id is not a form field: it comes from the page, and the server re-checks access.
const formSchema = updatePullRequestSchema.omit({ id: true });
type FormValues = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

/** Admin or the PR's own developer: edit title, description and status. */
export function EditPullRequestForm({
  pullRequest,
  onDone,
}: {
  pullRequest: { id: string; title: string; description: string | null; status: PullRequestStatus };
  onDone?: () => void;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: pullRequest.title,
      description: pullRequest.description ?? "",
      status: pullRequest.status,
    },
  });

  async function onSubmit(values: FormOutput) {
    setSaved(null);
    const result = await updatePullRequestAction({ ...values, id: pullRequest.id });
    if (!result.success) {
      applyServerErrors(setError, result, ["title", "description", "status"]);
      return;
    }
    setSaved("Pull request updated.");
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormField id="edit-pr-title" label="Title" error={errors.title?.message}>
        <Input {...describedBy("edit-pr-title", errors.title?.message)} {...register("title")} />
      </FormField>
      <FormField id="edit-pr-description" label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={4} {...describedBy("edit-pr-description", errors.description?.message)} {...register("description")} />
      </FormField>
      <FormField id="edit-pr-status" label="Status" error={errors.status?.message}>
        <Select className="sm:w-60" {...describedBy("edit-pr-status", errors.status?.message)} {...register("status")}>
          {PULL_REQUEST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Save changes
      </Button>
    </form>
  );
}
