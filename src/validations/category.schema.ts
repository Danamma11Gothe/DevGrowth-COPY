import { z } from "zod";
import { idField, optionalText, requiredText } from "@/validations/common";

export const createCategorySchema = z.object({
  name: requiredText("Category name", 60),
  description: optionalText("Description", 300),
});

export const updateCategorySchema = createCategorySchema.extend({
  id: idField("Category"),
});

export const categoryIdSchema = z.object({
  id: idField("Category"),
});

export type CategoryFormValues = z.input<typeof createCategorySchema>;
export type CreateCategoryInput = z.output<typeof createCategorySchema>;
export type UpdateCategoryInput = z.output<typeof updateCategorySchema>;
