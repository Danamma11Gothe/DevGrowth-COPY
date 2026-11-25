import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makeCategory, makeUser, resetDb } from "./helpers/db";
import { createLearningResourceSchema } from "@/validations/learning-resource.schema";
import {
  createLearningResource,
  deleteLearningResource,
  listLearningResources,
  listMistakeCategories,
  updateLearningResource,
} from "@/services/learning-resource.service";
import {
  createLearningResourceAction,
  listMistakeCategoriesAction,
} from "@/actions/learning-resource.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const input = (categoryId: string, url = "https://owasp.org/www-project-top-ten/") =>
  createLearningResourceSchema.parse({ title: "OWASP Top 10", url, categoryId });

describe("learning resource validation", () => {
  it("defaults the type to ARTICLE and trims fields", () => {
    expect(
      createLearningResourceSchema.parse({ title: " T ", url: " https://owasp.org ", categoryId: "c", description: "" })
    ).toEqual({ title: "T", url: "https://owasp.org", categoryId: "c", description: null, resourceType: "ARTICLE" });
  });

  it("rejects invalid URLs and unknown types", () => {
    const badUrl = createLearningResourceSchema.safeParse({ title: "T", url: "owasp.org", categoryId: "c" });
    expect(badUrl.error?.issues[0]?.message).toMatch(/valid web address/);
    const badType = createLearningResourceSchema.safeParse({
      title: "T",
      url: "https://owasp.org",
      categoryId: "c",
      resourceType: "PODCAST",
    });
    expect(badType.error?.issues[0]?.message).toBe("Choose a valid resource type.");
  });
});

describe("learning resource service", () => {
  it("admin adds, edits, lists and deletes a resource linked to a category", async () => {
    const admin = await makeUser("ADMIN");
    const security = await makeCategory("Security");
    const testing = await makeCategory("Testing");

    const created = await createLearningResource(admin, input(security.id));
    expect(created.category).toEqual({ id: security.id, name: "Security" });

    const moved = await updateLearningResource(admin, { ...input(testing.id), id: created.id, title: "Moved" });
    expect(moved).toMatchObject({ title: "Moved", category: { id: testing.id } });

    expect(await listLearningResources({ categoryId: testing.id })).toHaveLength(1);
    expect(await listLearningResources({ categoryId: security.id })).toHaveLength(0);

    await deleteLearningResource(admin, created.id);
    expect(await listLearningResources()).toHaveLength(0);
  });

  it("rejects the same URL twice in the same category, but allows it in another", async () => {
    const admin = await makeUser("ADMIN");
    const a = await makeCategory();
    const b = await makeCategory();
    await createLearningResource(admin, input(a.id));
    await expect(createLearningResource(admin, input(a.id))).rejects.toThrow(
      "This link is already listed for this category."
    );
    await expect(createLearningResource(admin, input(b.id))).resolves.toBeTruthy();
  });

  it("rejects an unknown category; edit/delete of a missing resource is 'not found'", async () => {
    const admin = await makeUser("ADMIN");
    const category = await makeCategory();
    await expect(createLearningResource(admin, input("missing"))).rejects.toThrow("Choose a valid category.");
    await expect(updateLearningResource(admin, { ...input(category.id), id: "missing" })).rejects.toThrow(
      "Learning resource was not found."
    );
    await expect(deleteLearningResource(admin, "missing")).rejects.toThrow("Learning resource was not found.");
  });

  it("non-admins cannot manage resources", async () => {
    const reviewer = await makeUser("REVIEWER");
    const category = await makeCategory();
    await expect(createLearningResource(reviewer, input(category.id))).rejects.toThrow(/Only admins/);
  });

  it("lists categories alphabetically", async () => {
    await makeCategory("Testing");
    await makeCategory("Error Handling");
    expect((await listMistakeCategories()).map((c) => c.name)).toEqual(["Error Handling", "Testing"]);
  });
});

describe("learning resource actions", () => {
  it("developers are blocked from adding resources", async () => {
    const category = await makeCategory();
    setActor(await makeUser("DEVELOPER"));
    await expect(createLearningResourceAction(input(category.id))).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("returns a URL field error from server-side validation", async () => {
    const category = await makeCategory();
    setActor(await makeUser("ADMIN"));
    const result = await createLearningResourceAction({ title: "X", url: "javascript:alert(1)", categoryId: category.id });
    expect(result.success === false && result.fieldErrors?.url?.[0]).toMatch(/valid web address/);
  });

  it("any logged-in user can list categories", async () => {
    await makeCategory("Security");
    setActor(await makeUser("DEVELOPER"));
    const result = await listMistakeCategoriesAction();
    expect(result.success && result.data.map((c) => c.name)).toEqual(["Security"]);
  });
});
