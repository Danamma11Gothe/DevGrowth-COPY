"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction, runAction } from "@/lib/action";
import type { ActionResult } from "@/types/action-result";
import {
  createLearningResourceSchema,
  learningResourceIdSchema,
  listLearningResourcesSchema,
  updateLearningResourceSchema,
} from "@/validations/learning-resource.schema";
import {
  createLearningResource,
  deleteLearningResource,
  listLearningResources,
  listMistakeCategories,
  updateLearningResource,
  type CategoryOption,
  type LearningResourceView,
} from "@/services/learning-resource.service";

export async function createLearningResourceAction(
  input: unknown
): Promise<ActionResult<LearningResourceView>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(createLearningResourceSchema, input, (data) =>
    createLearningResource(actor, data)
  );
}

export async function updateLearningResourceAction(
  input: unknown
): Promise<ActionResult<LearningResourceView>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(updateLearningResourceSchema, input, (data) =>
    updateLearningResource(actor, data)
  );
}

export async function deleteLearningResourceAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(learningResourceIdSchema, input, ({ id }) =>
    deleteLearningResource(actor, id)
  );
}

export async function listLearningResourcesAction(
  input: unknown
): Promise<ActionResult<LearningResourceView[]>> {
  await requireUser();
  return handleAction(listLearningResourcesSchema, input, (filter) =>
    listLearningResources(filter)
  );
}

export async function listMistakeCategoriesAction(): Promise<ActionResult<CategoryOption[]>> {
  await requireUser();
  return runAction(() => listMistakeCategories());
}
