import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import { conflict, forbidden, notFound, rethrowPrismaError } from "@/lib/errors";
import { isAdmin } from "@/authorization/policies";
import type { CreateCategoryInput, UpdateCategoryInput } from "@/validations/category.schema";

/**
 * Mistake categories (admin only).
 *
 * Delete is "safe": the schema would
 *   - refuse it if review comments or progress history use the category (Restrict), but
 *   - silently DELETE its learning resources (Cascade).
 * So we check all three first and refuse with a clear message.
 */

const categorySelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  _count: { select: { reviewComments: true, learningResources: true, progressHistory: true } },
} satisfies Prisma.MistakeCategorySelect;

export type CategoryWithUsage = Prisma.MistakeCategoryGetPayload<{ select: typeof categorySelect }>;

const DUPLICATE = "A category with this name already exists.";

function assertAdmin(actor: Actor): void {
  if (!isAdmin(actor)) throw forbidden("Only admins can manage categories.");
}

export async function listCategoriesWithUsage(actor: Actor): Promise<CategoryWithUsage[]> {
  assertAdmin(actor);
  return db.mistakeCategory.findMany({ select: categorySelect, orderBy: { name: "asc" } });
}

export async function createCategory(actor: Actor, data: CreateCategoryInput): Promise<CategoryWithUsage> {
  assertAdmin(actor);
  try {
    return await db.mistakeCategory.create({ data, select: categorySelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: DUPLICATE });
  }
}

export async function updateCategory(
  actor: Actor,
  { id, ...data }: UpdateCategoryInput
): Promise<CategoryWithUsage> {
  assertAdmin(actor);
  try {
    return await db.mistakeCategory.update({ where: { id }, data, select: categorySelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: DUPLICATE, notFound: "Category was not found." });
  }
}

export async function deleteCategory(actor: Actor, id: string): Promise<{ id: string }> {
  assertAdmin(actor);
  return db.$transaction(async (tx) => {
    const category = await tx.mistakeCategory.findUnique({ where: { id }, select: categorySelect });
    if (!category) throw notFound("Category");

    const { reviewComments, learningResources, progressHistory } = category._count;
    if (reviewComments + learningResources + progressHistory > 0) {
      const parts = [
        reviewComments ? `${reviewComments} review comment${reviewComments === 1 ? "" : "s"}` : null,
        learningResources ? `${learningResources} learning resource${learningResources === 1 ? "" : "s"}` : null,
        progressHistory ? `${progressHistory} progress record${progressHistory === 1 ? "" : "s"}` : null,
      ].filter(Boolean);
      throw conflict(
        `"${category.name}" is still used by ${parts.join(", ")}. It cannot be deleted; you can rename it instead.`
      );
    }

    await tx.mistakeCategory.delete({ where: { id } });
    return { id };
  });
}
