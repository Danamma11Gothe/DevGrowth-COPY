import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import { badRequest, forbidden, rethrowPrismaError } from "@/lib/errors";
import { isAdmin } from "@/authorization/policies";
import type {
  CreateLearningResourceInput,
  UpdateLearningResourceInput,
} from "@/validations/learning-resource.schema";

/**
 * Learning resources
 * ------------------
 * add / edit / delete: ADMIN only.
 * list (and list categories): any logged-in user.
 * Each resource belongs to one MistakeCategory (deleting a category would
 * cascade-delete its resources, but categories are Restrict-protected by comments).
 */

const resourceSelect = {
  id: true,
  title: true,
  description: true,
  url: true,
  resourceType: true,
  createdAt: true,
  category: { select: { id: true, name: true } },
} satisfies Prisma.LearningResourceSelect;

export type LearningResourceView = Prisma.LearningResourceGetPayload<{
  select: typeof resourceSelect;
}>;

const DUPLICATE_URL = "This link is already listed for this category.";

async function assertCategoryExists(categoryId: string): Promise<void> {
  const category = await db.mistakeCategory.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });
  if (!category) throw badRequest("Choose a valid category.");
}

export async function createLearningResource(
  actor: Actor,
  data: CreateLearningResourceInput
): Promise<LearningResourceView> {
  if (!isAdmin(actor)) throw forbidden("Only admins can add learning resources.");
  await assertCategoryExists(data.categoryId);
  try {
    return await db.learningResource.create({ data, select: resourceSelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: DUPLICATE_URL });
  }
}

export async function updateLearningResource(
  actor: Actor,
  { id, ...data }: UpdateLearningResourceInput
): Promise<LearningResourceView> {
  if (!isAdmin(actor)) throw forbidden("Only admins can edit learning resources.");
  await assertCategoryExists(data.categoryId);
  try {
    return await db.learningResource.update({ where: { id }, data, select: resourceSelect });
  } catch (error) {
    rethrowPrismaError(error, {
      unique: DUPLICATE_URL,
      notFound: "Learning resource was not found.",
    });
  }
}

export async function deleteLearningResource(actor: Actor, id: string): Promise<{ id: string }> {
  if (!isAdmin(actor)) throw forbidden("Only admins can delete learning resources.");
  try {
    await db.learningResource.delete({ where: { id } });
  } catch (error) {
    rethrowPrismaError(error, { notFound: "Learning resource was not found." });
  }
  return { id };
}

export async function listLearningResources(
  filter: { categoryId?: string } = {}
): Promise<LearningResourceView[]> {
  return db.learningResource.findMany({
    where: filter.categoryId ? { categoryId: filter.categoryId } : {},
    select: resourceSelect,
    orderBy: [{ category: { name: "asc" } }, { title: "asc" }],
  });
}

export type CategoryOption = { id: string; name: string; description: string | null };

/** All mistake categories, e.g. for <select> options in forms. */
export async function listMistakeCategories(): Promise<CategoryOption[]> {
  return db.mistakeCategory.findMany({
    select: { id: true, name: true, description: true },
    orderBy: { name: "asc" },
  });
}
