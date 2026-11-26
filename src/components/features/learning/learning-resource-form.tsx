"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ResourceType } from "@prisma/client";
import {
  createLearningResourceSchema,
  type CreateLearningResourceFormValues,
  type CreateLearningResourceInput,
} from "@/validations/learning-resource.schema";
import { RESOURCE_TYPES } from "@/validations/enums";
import { createLearningResourceAction, updateLearningResourceAction } from "@/actions/learning-resource.actions";
import type { LearningResourceView } from "@/services/learning-resource.service";
import { humanize } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

type CategoryOption = { id: string; name: string };
type ExistingResource = {
  id: string;
  title: string;
  description: string | null;
  url: string;
  resourceType: ResourceType;
  categoryId: string;
};

/** Admin: add a resource, or edit one when `resource` is given. */
export function LearningResourceForm({
  categories,
  resource,
  onSuccess,
  onCancel,
}: {
  categories: CategoryOption[];
  resource?: ExistingResource;
  onSuccess?: (resource: LearningResourceView) => void;
  onCancel?: () => void;
}) {
  const prefix = resource ? `resource-${resource.id}` : "resource-new";
  const [saved, setSaved] = useState<string | null>(null);
  const empty = { title: "", url: "", description: "", resourceType: "ARTICLE" as const, categoryId: "" };
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateLearningResourceFormValues, unknown, CreateLearningResourceInput>({
    resolver: zodResolver(createLearningResourceSchema),
    defaultValues: resource
      ? { ...resource, description: resource.description ?? "" }
      : empty,
  });

  async function onSubmit(values: CreateLearningResourceInput) {
    setSaved(null);
    const result = resource
      ? await updateLearningResourceAction({ ...values, id: resource.id })
      : await createLearningResourceAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["title", "url", "description", "resourceType", "categoryId"]);
      return;
    }
    if (!resource) reset(empty);
    setSaved(resource ? "Resource updated." : `"${result.data.title}" added to ${result.data.category.name}.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormField id={`${prefix}-title`} label="Title" error={errors.title?.message}>
        <Input {...describedBy(`${prefix}-title`, errors.title?.message)} {...register("title")} />
      </FormField>
      <FormField id={`${prefix}-url`} label="Link" hint="Must start with https:// or http://" error={errors.url?.message}>
        <Input type="url" {...describedBy(`${prefix}-url`, errors.url?.message)} {...register("url")} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${prefix}-category`} label="Category" error={errors.categoryId?.message}>
          <Select {...describedBy(`${prefix}-category`, errors.categoryId?.message)} {...register("categoryId")}>
            <option value="">Choose a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={`${prefix}-type`} label="Type" error={errors.resourceType?.message}>
          <Select {...describedBy(`${prefix}-type`, errors.resourceType?.message)} {...register("resourceType")}>
            {RESOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField id={`${prefix}-description`} label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={3} {...describedBy(`${prefix}-description`, errors.description?.message)} {...register("description")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          {resource ? "Save changes" : "Add resource"}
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
