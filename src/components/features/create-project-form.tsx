"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createProjectSchema,
  type CreateProjectFormValues,
  type CreateProjectInput,
} from "@/validations/project.schema";
import { createProjectAction } from "@/actions/project.actions";
import type { ProjectSummary } from "@/services/project.service";
import {
  applyServerErrors,
  FormField,
  FormMessage,
  inputClass,
  SubmitButton,
} from "@/components/ui/form-controls";

/**
 * Data flow: user types -> zodResolver validates in the browser ->
 * createProjectAction (server) validates again -> project.service -> Prisma -> SQLite.
 */
export function CreateProjectForm({ onSuccess }: { onSuccess?: (project: ProjectSummary) => void }) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateProjectFormValues, unknown, CreateProjectInput>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: { name: "", description: "" },
  });

  async function onSubmit(values: CreateProjectInput) {
    setSaved(null);
    const result = await createProjectAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "description"]);
      return;
    }
    reset();
    setSaved(`Project "${result.data.name}" created.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id="project-name" label="Project name" error={errors.name?.message}>
        <input id="project-name" className={inputClass} aria-invalid={!!errors.name} {...register("name")} />
      </FormField>
      <FormField id="project-description" label="Description (optional)" error={errors.description?.message}>
        <textarea id="project-description" rows={3} className={inputClass} {...register("description")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <SubmitButton pending={isSubmitting}>Create project</SubmitButton>
    </form>
  );
}
