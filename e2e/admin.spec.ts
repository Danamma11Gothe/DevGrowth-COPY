import { expect, test } from "@playwright/test";
import { e2ePassword } from "./support/env";
import { PROJECTS, USERS } from "./support/data";
import { e2eDb, loginAs, navLabels } from "./support/helpers";

test.describe("Admin", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "admin");
  });

  test("dashboard shows the real numbers from the database", async ({ page }) => {
    const db = e2eDb();
    const expected = {
      Projects: await db.project.count(),
      Developers: await db.user.count({ where: { role: "DEVELOPER" } }),
      Reviewers: await db.user.count({ where: { role: "REVIEWER" } }),
      "Pull requests": await db.pullRequest.count(),
      "Review comments": await db.reviewComment.count(),
    };
    await expect(page.getByRole("heading", { level: 1, name: `Welcome, ${USERS.admin.name}` })).toBeVisible();
    for (const [label, value] of Object.entries(expected)) {
      const tile = page.locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
      await expect(tile, label).toHaveText(String(value));
    }
    expect(expected.Projects).toBeGreaterThan(0);
    expect(await navLabels(page)).toContain("User Management");
  });

  test("creates a project", async ({ page }) => {
    await page.goto("/admin/projects");
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByLabel("Project name").fill("E2E Gamma");
    await page.getByLabel("Description (optional)").fill("Created by the admin e2e test.");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/admin\/projects\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: "E2E Gamma" })).toBeVisible();
    expect(await e2eDb().project.count({ where: { name: "E2E Gamma" } })).toBe(1);
  });

  test("creates a user", async ({ page }) => {
    await page.goto("/admin/users");
    await page.getByRole("button", { name: "New user" }).click();
    await page.getByLabel("Full name").fill("Nia New");
    await page.getByLabel("Email").fill("e2e.nia@example.test");
    await page.getByLabel("Initial password").fill(e2ePassword());
    await page.getByLabel("Role", { exact: true }).selectOption("DEVELOPER");
    await page.getByRole("button", { name: "Create user" }).click();
    await expect(page.getByText("Nia New (developer) created.")).toBeVisible();
    await expect(page.getByRole("row", { name: /Nia New/ })).toBeVisible();
  });

  test("changes a user's role", async ({ page }) => {
    await page.goto("/admin/users");
    const row = page.getByRole("row", { name: new RegExp(USERS.promote.name) });
    await row.getByLabel(`Role for ${USERS.promote.name}`).selectOption("DEVELOPER");
    await row.getByRole("button", { name: "Change role" }).click();
    await expect(page.getByText(`${USERS.promote.name} is now Developer.`)).toBeVisible();
    const user = await e2eDb().user.findUniqueOrThrow({ where: { email: USERS.promote.email } });
    expect(user.role).toBe("DEVELOPER");
  });

  test("creates a pull request", async ({ page }) => {
    await page.goto("/admin/pull-requests/new");
    await page.getByLabel("Project").selectOption({ label: PROJECTS.alpha });
    await page.getByLabel("Developer").selectOption({ label: USERS.otherDev.name });
    await page.getByLabel("Title").fill("Admin recorded PR");
    await page.getByLabel("From Branch").fill("feature/admin-recorded");
    await page.getByLabel("To Branch").fill("main");
    await page.getByRole("button", { name: "Create pull request" }).click();
    await expect(page).toHaveURL(/\/admin\/pull-requests\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: /Admin recorded PR/ })).toBeVisible();
  });

  test("adds, edits and deletes a learning resource", async ({ page }) => {
    await page.goto("/admin/learning-resources");
    await page.getByRole("button", { name: "Add resource" }).click();
    await page.getByLabel("Title").fill("Testing basics");
    await page.getByLabel("Link").fill("https://example.test/testing-basics");
    await page.getByLabel("Category").selectOption({ label: "Testing" });
    await page.getByRole("button", { name: "Add resource" }).click();
    await expect(page.getByText('"Testing basics" added to Testing.')).toBeVisible();
    await expect(page.getByRole("link", { name: /Testing basics/ })).toBeVisible();

    await page.getByRole("button", { name: "Edit Testing basics" }).click();
    await page.locator('[id$="-title"]').last().fill("Testing basics (updated)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("link", { name: /Testing basics \(updated\)/ })).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete Testing basics (updated)" }).click();
    await expect(page.getByRole("link", { name: /Testing basics/ })).toHaveCount(0);
    expect(await e2eDb().learningResource.count({ where: { title: { startsWith: "Testing basics" } } })).toBe(0);
  });

  test("adds, renames and deletes a category", async ({ page }) => {
    await page.goto("/admin/settings");
    await page.getByRole("link", { name: "Manage categories" }).click();
    await expect(page).toHaveURL("/admin/settings/categories");
    await page.getByLabel("Name").fill("Accessibility");
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByText('Category "Accessibility" created.')).toBeVisible();

    const row = page.getByRole("row", { name: /Accessibility/ });
    await row.getByRole("button", { name: "Edit Accessibility" }).click();
    await row.getByLabel("Name").fill("Accessibility & a11y");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("cell", { name: /Accessibility & a11y/ })).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete Accessibility & a11y" }).click();
    await expect(page.getByText('"Accessibility & a11y" was deleted.')).toBeVisible();
    expect(await e2eDb().mistakeCategory.count({ where: { name: { startsWith: "Accessibility" } } })).toBe(0);
  });

  test("a category in use cannot be deleted", async ({ page }) => {
    await page.goto("/admin/settings/categories");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete Null Safety" }).click();
    await expect(page.getByRole("alert").or(page.locator("[role=status]")).filter({ hasText: /cannot|in use|used/i })).toBeVisible();
    expect(await e2eDb().mistakeCategory.count({ where: { name: "Null Safety" } })).toBe(1);
  });
});
