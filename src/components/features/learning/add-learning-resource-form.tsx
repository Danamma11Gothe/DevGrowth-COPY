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
import { humanize } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

type CategoryOption = { id: string; name: string };

/** Admin form (mounted in Stage C on the Learning Resources page). */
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
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormField id="resource-title" label="Title" error={errors.title?.message}>
        <Input {...describedBy("resource-title", errors.title?.message)} {...register("title")} />
      </FormField>
      <FormField id="resource-url" label="Link" hint="Must start with https:// or http://" error={errors.url?.message}>
        <Input type="url" {...describedBy("resource-url", errors.url?.message)} {...register("url")} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="resource-category" label="Category" error={errors.categoryId?.message}>
          <Select {...describedBy("resource-category", errors.categoryId?.message)} {...register("categoryId")}>
            <option value="">Choose a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="resource-type" label="Type" error={errors.resourceType?.message}>
          <Select {...describedBy("resource-type", errors.resourceType?.message)} {...register("resourceType")}>
            {RESOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField id="resource-description" label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={3} {...describedBy("resource-description", errors.description?.message)} {...register("description")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Add resource
      </Button>
    </form>
  );
}
