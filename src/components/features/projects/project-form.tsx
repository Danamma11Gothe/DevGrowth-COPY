"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createProjectSchema,
  type CreateProjectFormValues,
  type CreateProjectInput,
} from "@/validations/project.schema";
import { createProjectAction, updateProjectAction } from "@/actions/project.actions";
import type { ProjectSummary } from "@/services/project.service";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

type ExistingProject = { id: string; name: string; description: string | null; repositoryUrl: string | null };

/**
 * Create (no `project` prop) or edit (with `project`) a project. Admin only:
 * the server action checks the role again.
 * Data flow: zodResolver (browser) -> create/updateProjectAction (Zod again on
 * the server) -> project.service -> Prisma -> SQLite -> revalidatePath.
 */
export function ProjectForm({
  project,
  onSuccess,
  onCancel,
}: {
  project?: ExistingProject;
  onSuccess?: (project: ProjectSummary) => void;
  onCancel?: () => void;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateProjectFormValues, unknown, CreateProjectInput>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: {
      name: project?.name ?? "",
      description: project?.description ?? "",
      repositoryUrl: project?.repositoryUrl ?? "",
    },
  });

  async function onSubmit(values: CreateProjectInput) {
    setSaved(null);
    const result = project
      ? await updateProjectAction({ ...values, id: project.id })
      : await createProjectAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "description", "repositoryUrl"]);
      return;
    }
    if (!project) {
      reset();
    } else {
      // Show the saved (normalised) values, e.g. a trailing ".git" removed.
      reset({
        name: result.data.name,
        description: result.data.description ?? "",
        repositoryUrl: result.data.repositoryUrl ?? "",
      });
    }
    setSaved(project ? "Project updated." : `Project "${result.data.name}" created.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormField id="project-name" label="Project name" error={errors.name?.message}>
        <Input {...describedBy("project-name", errors.name?.message)} {...register("name")} />
      </FormField>
      <FormField id="project-description" label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={3} {...describedBy("project-description", errors.description?.message)} {...register("description")} />
      </FormField>
      <FormField
        id="project-repository-url"
        label="GitHub Repository URL (optional)"
        error={errors.repositoryUrl?.message}
        hint="This project's own repository, e.g. https://github.com/company/buildpulse. Each project needs a different one. Leave empty if not connected yet."
      >
        <Input
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://github.com/owner/repository"
          {...describedBy("project-repository-url", errors.repositoryUrl?.message)}
          {...register("repositoryUrl")}
        />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          {project ? "Save changes" : "Create project"}
        </Button>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
