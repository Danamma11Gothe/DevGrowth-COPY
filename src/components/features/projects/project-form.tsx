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

type ExistingProject = { id: string; name: string; description: string | null };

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
    defaultValues: { name: project?.name ?? "", description: project?.description ?? "" },
  });

  async function onSubmit(values: CreateProjectInput) {
    setSaved(null);
    const result = project
      ? await updateProjectAction({ ...values, id: project.id })
      : await createProjectAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "description"]);
      return;
    }
    if (!project) reset();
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
