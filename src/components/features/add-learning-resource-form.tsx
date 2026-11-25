"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createLearningResourceSchema,
  type CreateLearningResourceFormValues,
  type CreateLearningResourceInput,
} from "@/validations/learning-resource.schema";
import { RESOURCE_TYPES } from "@/validations/enums";
import { createLearningResourceAction } from "@/actions/learning-resource.actions";
import type { LearningResourceView } from "@/services/learning-resource.service";
import {
  applyServerErrors,
  FormField,
  FormMessage,
  inputClass,
  SubmitButton,
} from "@/components/ui/form-controls";

type CategoryOption = { id: string; name: string };

export function AddLearningResourceForm({
  categories,
  onSuccess,
}: {
  categories: CategoryOption[];
  onSuccess?: (resource: LearningResourceView) => void;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateLearningResourceFormValues, unknown, CreateLearningResourceInput>({
    resolver: zodResolver(createLearningResourceSchema),
    defaultValues: { title: "", url: "", description: "", resourceType: "ARTICLE", categoryId: "" },
  });

  async function onSubmit(values: CreateLearningResourceInput) {
    setSaved(null);
    const result = await createLearningResourceAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["title", "url", "description", "resourceType", "categoryId"]);
      return;
    }
    reset();
    setSaved(`"${result.data.title}" added to ${result.data.category.name}.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id="resource-title" label="Title" error={errors.title?.message}>
        <input id="resource-title" className={inputClass} {...register("title")} />
      </FormField>
      <FormField id="resource-url" label="Link (https://…)" error={errors.url?.message}>
        <input id="resource-url" type="url" className={inputClass} {...register("url")} />
      </FormField>
      <FormField id="resource-category" label="Category" error={errors.categoryId?.message}>
        <select id="resource-category" className={inputClass} {...register("categoryId")}>
          <option value="">Choose a category…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </FormField>
      <FormField id="resource-type" label="Type" error={errors.resourceType?.message}>
        <select id="resource-type" className={inputClass} {...register("resourceType")}>
          {RESOURCE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.toLowerCase()}
            </option>
          ))}
        </select>
      </FormField>
      <FormField id="resource-description" label="Description (optional)" error={errors.description?.message}>
        <textarea id="resource-description" rows={3} className={inputClass} {...register("description")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <SubmitButton pending={isSubmitting}>Add resource</SubmitButton>
    </form>
  );
}
