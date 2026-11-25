"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createPullRequestSchema,
  type CreatePullRequestFormValues,
  type CreatePullRequestInput,
} from "@/validations/pull-request.schema";
import { PULL_REQUEST_STATUSES } from "@/validations/enums";
import { createPullRequestAction } from "@/actions/pull-request.actions";
import type { PullRequestSummary } from "@/services/pull-request.service";
import {
  applyServerErrors,
  FormField,
  FormMessage,
  inputClass,
  SubmitButton,
} from "@/components/ui/form-controls";

type Option = { id: string; name: string };

/**
 * `developers`: options for the developer dropdown (admins).
 * For a logged-in developer, pass only themself; the server rejects any
 * other developerId anyway.
 */
export function CreatePullRequestForm({
  projects,
  developers,
  onSuccess,
}: {
  projects: Option[];
  developers: Option[];
  onSuccess?: (pr: PullRequestSummary) => void;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreatePullRequestFormValues, unknown, CreatePullRequestInput>({
    resolver: zodResolver(createPullRequestSchema),
    defaultValues: {
      projectId: "",
      developerId: developers.length === 1 ? developers[0]?.id : "",
      title: "",
      description: "",
      status: "OPEN",
    },
  });

  async function onSubmit(values: CreatePullRequestInput) {
    setSaved(null);
    const result = await createPullRequestAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["projectId", "developerId", "title", "description", "status"]);
      return;
    }
    reset();
    setSaved(`PR #${result.data.number} created in ${result.data.project.name}.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id="pr-project" label="Project" error={errors.projectId?.message}>
        <select id="pr-project" className={inputClass} {...register("projectId")}>
          <option value="">Choose a project…</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </FormField>
      <FormField id="pr-developer" label="Developer" error={errors.developerId?.message}>
        <select id="pr-developer" className={inputClass} {...register("developerId")}>
          <option value="">Choose a developer…</option>
          {developers.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </FormField>
      <FormField id="pr-title" label="Title" error={errors.title?.message}>
        <input id="pr-title" className={inputClass} {...register("title")} />
      </FormField>
      <FormField id="pr-description" label="Description (optional)" error={errors.description?.message}>
        <textarea id="pr-description" rows={4} className={inputClass} {...register("description")} />
      </FormField>
      <FormField id="pr-status" label="Status" error={errors.status?.message}>
        <select id="pr-status" className={inputClass} {...register("status")}>
          {PULL_REQUEST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ").toLowerCase()}
            </option>
          ))}
        </select>
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <SubmitButton pending={isSubmitting}>Create pull request</SubmitButton>
    </form>
  );
}
