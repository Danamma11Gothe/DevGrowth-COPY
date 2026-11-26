"use server";

import { requireRole } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import { revalidateOnSuccess } from "@/lib/revalidate";
import type { ActionResult } from "@/types/action-result";
import { categoryIdSchema, createCategorySchema, updateCategorySchema } from "@/validations/category.schema";
import { createCategory, deleteCategory, updateCategory, type CategoryWithUsage } from "@/services/category.service";

/** Category names appear on many pages (forms, filters, feedback, analytics). */
const categoryPaths = () => ["/settings/categories", "/learning-resources", "/review-feedback", "/feedback", "/team-insights"];

export async function createCategoryAction(input: unknown): Promise<ActionResult<CategoryWithUsage>> {
  const actor = await requireRole(["ADMIN"]);
  const result = await handleAction(createCategorySchema, input, (data) => createCategory(actor, data));
  return revalidateOnSuccess(result, categoryPaths);
}

export async function updateCategoryAction(input: unknown): Promise<ActionResult<CategoryWithUsage>> {
  const actor = await requireRole(["ADMIN"]);
  const result = await handleAction(updateCategorySchema, input, (data) => updateCategory(actor, data));
  return revalidateOnSuccess(result, categoryPaths);
}

export async function deleteCategoryAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const actor = await requireRole(["ADMIN"]);
  const result = await handleAction(categoryIdSchema, input, ({ id }) => deleteCategory(actor, id));
  return revalidateOnSuccess(result, categoryPaths);
}
