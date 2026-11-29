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
import type { CreatedPullRequest } from "@/services/pull-request.service";
import { humanize } from "@/lib/format";
import { RepositoryLink } from "@/components/features/projects/repository-link";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

export type PullRequestProjectOption = {
  id: string;
  name: string;
  /** This project's own GitHub repository (null = not connected). */
  repositoryUrl: string | null;
  /** Developers who are members of this project. */
  developers: { id: string; name: string }[];
  /** Reviewers who are members of this project (the only ones that can be assigned). */
  reviewers: { id: string; name: string }[];
};

const SERVER_FIELDS = [
  "projectId",
  "developerId",
  "title",
  "description",
  "status",
  "sourceBranch",
  "targetBranch",
  "reviewerId",
] as const;

/**
 * Create a pull request.
 * - Admin: chooses the project, then a developer who is a member of it.
 * - Developer (`self` given): no developer picker. The hidden value is ignored
 *   by the server anyway; it always uses the logged-in developer.
 * The GitHub repository is shown read-only from the selected project; branches
 * are typed by hand (no GitHub lookup yet); the reviewer list is the selected
 * project's reviewers. The server re-checks all of it.
 */
export function PullRequestForm({
  projects,
  self,
  onSuccess,
}: {
  projects: PullRequestProjectOption[];
  self?: { id: string; name: string };
  onSuccess?: (pr: CreatedPullRequest) => void;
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
      sourceBranch: "",
      targetBranch: "",
      reviewerId: "",
    },
  });

  const projectId = watch("projectId");
  const selectedProject = projects.find((p) => p.id === projectId);
  const developers = selectedProject?.developers ?? [];
  const reviewers = selectedProject?.reviewers ?? [];

  async function onSubmit(values: CreatePullRequestInput) {
    const result = await createPullRequestAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, SERVER_FIELDS);
      return;
    }
    onSuccess?.(result.data);
  }

  let reviewerHint: string | undefined;
  if (!selectedProject) reviewerHint = "Choose a project first.";
  else if (reviewers.length === 0) {
    reviewerHint = "This project has no reviewers yet. An admin must add a reviewer to the project before one can be assigned.";
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="pr-project" label="Project" error={errors.projectId?.message}>
          <Select
            {...describedBy("pr-project", errors.projectId?.message)}
            {...register("projectId", {
              // a different project has different members: clear the people chosen
              onChange: () => {
                if (!self) setValue("developerId", "");
                setValue("reviewerId", "");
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

      {/* Not an input: the repository always comes from the selected project. */}
      <div className="text-sm" aria-live="polite">
        <span className="font-medium text-zinc-800">GitHub Repository: </span>
        {selectedProject ? (
          <RepositoryLink url={selectedProject.repositoryUrl} />
        ) : (
          <span className="text-zinc-500">Choose a project first.</span>
        )}
      </div>

      <FormField id="pr-title" label="Title" error={errors.title?.message}>
        <Input {...describedBy("pr-title", errors.title?.message)} {...register("title")} />
      </FormField>
      <FormField id="pr-description" label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={4} {...describedBy("pr-description", errors.description?.message)} {...register("description")} />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="pr-source-branch"
          label="From Branch"
          hint="The branch with your changes, e.g. feature/login"
          error={errors.sourceBranch?.message}
        >
          <Input
            autoComplete="off"
            spellCheck={false}
            placeholder="feature/login"
            {...describedBy("pr-source-branch", errors.sourceBranch?.message)}
            {...register("sourceBranch")}
          />
        </FormField>
        <FormField
          id="pr-target-branch"
          label="To Branch"
          hint="The branch to merge into, e.g. main"
          error={errors.targetBranch?.message}
        >
          <Input
            autoComplete="off"
            spellCheck={false}
            placeholder="main"
            {...describedBy("pr-target-branch", errors.targetBranch?.message)}
            {...register("targetBranch")}
          />
        </FormField>
      </div>

      <FormField
        id="pr-reviewer"
        label="Assigned Reviewer (optional)"
        hint={reviewerHint}
        error={errors.reviewerId?.message}
      >
        <Select
          className="sm:w-80"
          disabled={!selectedProject || reviewers.length === 0}
          {...describedBy("pr-reviewer", errors.reviewerId?.message)}
          {...register("reviewerId")}
        >
          <option value="">{reviewers.length ? "No reviewer yet" : "No eligible reviewers"}</option>
          {reviewers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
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
