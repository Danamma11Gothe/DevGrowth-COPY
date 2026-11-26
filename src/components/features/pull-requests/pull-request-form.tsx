"use client";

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
import { humanize } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

export type PullRequestProjectOption = {
  id: string;
  name: string;
  /** Developers who are members of this project. */
  developers: { id: string; name: string }[];
};

/**
 * Create a pull request.
 * - Admin: chooses the project, then a developer who is a member of it.
 * - Developer (`self` given): no developer picker. The hidden value is ignored
 *   by the server anyway; it always uses the logged-in developer.
 */
export function PullRequestForm({
  projects,
  self,
  onSuccess,
}: {
  projects: PullRequestProjectOption[];
  self?: { id: string; name: string };
  onSuccess?: (pr: PullRequestSummary) => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreatePullRequestFormValues, unknown, CreatePullRequestInput>({
    resolver: zodResolver(createPullRequestSchema),
    defaultValues: {
      projectId: projects.length === 1 ? projects[0]?.id : "",
      developerId: self?.id ?? "",
      title: "",
      description: "",
      status: "OPEN",
    },
  });

  const projectId = watch("projectId");
  const developers = projects.find((p) => p.id === projectId)?.developers ?? [];

  async function onSubmit(values: CreatePullRequestInput) {
    const result = await createPullRequestAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["projectId", "developerId", "title", "description", "status"]);
      return;
    }
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="pr-project" label="Project" error={errors.projectId?.message}>
          <Select
            {...describedBy("pr-project", errors.projectId?.message)}
            {...register("projectId", {
              // a different project has different members: clear the developer
              onChange: () => {
                if (!self) setValue("developerId", "");
              },
            })}
          >
            <option value="">Choose a project…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </FormField>

        {self ? (
          <input type="hidden" {...register("developerId")} />
        ) : (
          <FormField
            id="pr-developer"
            label="Developer"
            hint={projectId ? undefined : "Choose a project first."}
            error={errors.developerId?.message}
          >
            <Select
              disabled={!projectId}
              {...describedBy("pr-developer", errors.developerId?.message)}
              {...register("developerId")}
            >
              <option value="">{developers.length ? "Choose a developer…" : "No developers in this project"}</option>
              {developers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </FormField>
        )}
      </div>

      <FormField id="pr-title" label="Title" error={errors.title?.message}>
        <Input {...describedBy("pr-title", errors.title?.message)} {...register("title")} />
      </FormField>
      <FormField id="pr-description" label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={4} {...describedBy("pr-description", errors.description?.message)} {...register("description")} />
      </FormField>
      <FormField id="pr-status" label="Status" error={errors.status?.message}>
        <Select className="sm:w-60" {...describedBy("pr-status", errors.status?.message)} {...register("status")}>
          {PULL_REQUEST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <Button type="submit" loading={isSubmitting}>
        Create pull request
      </Button>
    </form>
  );
}
