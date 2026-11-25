import { z } from "zod";
import { RESOURCE_TYPES } from "@/validations/enums";
import { idField, optionalText, requiredText, urlField } from "@/validations/common";

export const createLearningResourceSchema = z.object({
  title: requiredText("Title", 200),
  description: optionalText("Description", 1000),
  url: urlField,
  resourceType: z.enum(RESOURCE_TYPES, { error: "Choose a valid resource type." }).default("ARTICLE"),
  categoryId: idField("Category"),
});

export const updateLearningResourceSchema = createLearningResourceSchema.extend({
  id: idField("Learning resource"),
});

export const learningResourceIdSchema = z.object({
  id: idField("Learning resource"),
});

export const listLearningResourcesSchema = z.object({
  categoryId: idField("Category").optional(),
});

export type CreateLearningResourceFormValues = z.input<typeof createLearningResourceSchema>;
export type CreateLearningResourceInput = z.output<typeof createLearningResourceSchema>;
export type UpdateLearningResourceInput = z.output<typeof updateLearningResourceSchema>;
