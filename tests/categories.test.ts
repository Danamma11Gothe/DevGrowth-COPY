import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makeCategory, makeComment, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { createCategorySchema } from "@/validations/category.schema";
import {
  createCategory,
  deleteCategory,
  listCategoriesWithUsage,
  updateCategory,
} from "@/services/category.service";
import { createCategoryAction, deleteCategoryAction } from "@/actions/category.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

describe("category validation", () => {
  it("trims names and rejects blank / too long ones", () => {
    expect(createCategorySchema.parse({ name: "  Logging ", description: "" })).toEqual({ name: "Logging", description: null });
    expect(createCategorySchema.safeParse({ name: "  " }).error?.issues[0]?.message).toBe("Category name is required.");
    expect(createCategorySchema.safeParse({ name: "x".repeat(61) }).success).toBe(false);
  });
});

describe("category service", () => {
  it("admin creates, renames and lists categories with usage counts", async () => {
    const admin = await makeUser("ADMIN");
    const created = await createCategory(admin, { name: "Logging", description: null });
    await updateCategory(admin, { id: created.id, name: "Logging & Tracing", description: "Logs" });
    const [row] = await listCategoriesWithUsage(admin);
    expect(row).toMatchObject({
      name: "Logging & Tracing",
      _count: { reviewComments: 0, learningResources: 0, progressHistory: 0 },
    });
  });

  it("rejects duplicate names and unknown ids", async () => {
    const admin = await makeUser("ADMIN");
    await createCategory(admin, { name: "Logging", description: null });
    await expect(createCategory(admin, { name: "Logging", description: null })).rejects.toThrow(
      "A category with this name already exists."
    );
    await expect(updateCategory(admin, { id: "missing", name: "X", description: null })).rejects.toThrow(
      "Category was not found."
    );
    await expect(deleteCategory(admin, "missing")).rejects.toThrow("Category was not found.");
  });

  it("deletes an unused category", async () => {
    const admin = await makeUser("ADMIN");
    const c = await createCategory(admin, { name: "Unused", description: null });
    await deleteCategory(admin, c.id);
    expect(await db.mistakeCategory.count()).toBe(0);
  });

  it("blocks delete when review comments use the category", async () => {
    const { admin, reviewer, dev, project, category } = await makeWorld();
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id);
    await expect(deleteCategory(admin, category.id)).rejects.toThrow(/still used by 1 review comment\./);
  });

  it("blocks delete when learning resources use it (they would otherwise be cascade-deleted)", async () => {
    const admin = await makeUser("ADMIN");
    const category = await makeCategory("Security");
    await db.learningResource.create({ data: { title: "OWASP", url: "https://owasp.org/", categoryId: category.id } });
    await expect(deleteCategory(admin, category.id)).rejects.toThrow(/1 learning resource/);
    expect(await db.learningResource.count()).toBe(1);
  });

  it("blocks delete when progress history uses it", async () => {
    const admin = await makeUser("ADMIN");
    const dev = await makeUser("DEVELOPER");
    const category = await makeCategory("Testing");
    await db.progressHistory.create({ data: { developerId: dev.id, categoryId: category.id, eventType: "MISTAKE_FLAGGED" } });
    await expect(deleteCategory(admin, category.id)).rejects.toThrow(/1 progress record/);
  });

  it("is admin-only", async () => {
    const reviewer = await makeUser("REVIEWER");
    await expect(createCategory(reviewer, { name: "X", description: null })).rejects.toThrow(
      "Only admins can manage categories."
    );
    await expect(listCategoriesWithUsage(reviewer)).rejects.toThrow("Only admins can manage categories.");
  });
});

describe("category actions", () => {
  it("non-admins are blocked at the guard", async () => {
    setActor(await makeUser("REVIEWER"));
    await expect(createCategoryAction({ name: "X" })).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("returns the friendly block message", async () => {
    const { admin, reviewer, dev, project, category } = await makeWorld();
    await makeComment((await makePullRequest(project.id, dev.id)).id, reviewer.id, category.id);
    setActor(admin);
    const result = await deleteCategoryAction({ id: category.id });
    expect(result.success === false && result.error).toMatch(/cannot be deleted; you can rename it instead/);
  });
});
