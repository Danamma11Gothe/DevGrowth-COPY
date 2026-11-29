import { expect, test } from "@playwright/test";
import { COMMENTS, PROJECTS, PRS, USERS } from "./support/data";
import { loginAs, navLabels } from "./support/helpers";

test.describe("Reviewer", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "reviewer");
  });

  test("sees the reviewer dashboard and navigation", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1, name: `Welcome, ${USERS.reviewer.name}` })).toBeVisible();
    const labels = await navLabels(page);
    expect(labels).toContain("Assigned Projects");
    expect(labels).not.toContain("User Management");
    expect(labels).not.toContain("Settings");
  });

  test("sees only the projects they are assigned to", async ({ page }) => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Assigned Projects" }).click();
    await expect(page).toHaveURL("/reviewer/projects");
    await expect(page.getByRole("link", { name: PROJECTS.alpha })).toBeVisible();
    await expect(page.getByText(PROJECTS.beta)).toHaveCount(0);

    await page.goto("/reviewer/pull-requests");
    await expect(page.getByText(PRS.omarBeta)).toHaveCount(0);
    await page.goto("/reviewer/review-feedback");
    await expect(page.getByText(COMMENTS.betaSecret)).toHaveCount(0);
  });

  test("adds a comment, sees the recurring result, edits it and resolves it", async ({ page }) => {
    await page.goto("/reviewer/pull-requests");
    await page.getByRole("link", { name: new RegExp(PRS.danaThree) }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PRS.danaThree) })).toBeVisible();

    // Add: "Testing" was already flagged on another of Dana's PRs -> recurring
    await page.getByLabel("Category").selectOption({ label: "Testing" });
    await page.getByLabel("Severity").selectOption("HIGH");
    await page.getByLabel("Comment").fill("Add a unit test for the discount rule.");
    await page.getByRole("button", { name: "Add comment" }).click();
    await expect(page.getByText("Comment added.")).toBeVisible();
    const recurring = page.getByRole("region", { name: "Recurring feedback check" });
    await expect(recurring).toContainText("Testing: 2 different pull requests");
    await expect(recurring).toContainText("Recurring");
    await expect(recurring).toContainText("Same category, not necessarily the same mistake.");

    // Edit own comment
    const item = page.getByRole("listitem").filter({ hasText: "Add a unit test for the discount rule." });
    await item.getByRole("button", { name: "Edit" }).click();
    // in edit mode the text sits inside a textarea, so find the item by its editor instead
    const editor = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Save" }) });
    await expect(editor.getByLabel("Comment")).toHaveValue("Add a unit test for the discount rule.");
    await editor.getByLabel("Comment").fill("Add unit tests for the discount rule, including 0%.");
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Comment updated.")).toBeVisible();
    const edited = page.getByRole("listitem").filter({ hasText: "Add unit tests for the discount rule, including 0%." });
    await expect(edited).toBeVisible();

    // Resolve
    await edited.getByRole("button", { name: "Resolve" }).click();
    await expect(page.getByText('Comment marked "Resolved".')).toBeVisible();
    await expect(edited.getByText("Resolved", { exact: true })).toBeVisible();
  });

  test("marks an open comment not applicable and answers a disputed one", async ({ page }) => {
    await page.goto("/reviewer/pull-requests");
    await page.getByRole("link", { name: new RegExp(PRS.danaTwo) }).first().click();
    const testing = page.getByRole("listitem").filter({ hasText: COMMENTS.danaTesting });
    await testing.getByRole("button", { name: "Mark not applicable" }).click();
    await expect(page.getByText('Comment marked "Not applicable".')).toBeVisible();
    await expect(testing.getByText("Not applicable", { exact: true })).toBeVisible();

    await page.goto("/reviewer/pull-requests");
    await page.getByRole("link", { name: new RegExp(PRS.danaOne) }).first().click();
    const disputed = page.getByRole("listitem").filter({ hasText: COMMENTS.danaDisputed });
    await expect(disputed.getByText("Disputed", { exact: true })).toBeVisible();
    // A reviewer answers a dispute: accept it (Not applicable), resolve it, or reopen it
    await expect(disputed.getByRole("button", { name: "Reopen" })).toBeVisible();
    await expect(disputed.getByRole("button", { name: "Resolve" })).toBeVisible();
    await disputed.getByRole("button", { name: "Mark not applicable" }).click();
    await expect(disputed.getByText("Not applicable", { exact: true })).toBeVisible();
  });

  test("sees the recurring issues of their projects only", async ({ page }) => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Recurring Issues" }).click();
    await expect(page).toHaveURL("/reviewer/recurring-issues");
    await expect(page.getByText(USERS.dev.name).first()).toBeVisible();
    await expect(page.getByText("Null Safety").first()).toBeVisible();
    await expect(page.getByText(COMMENTS.betaSecret)).toHaveCount(0);
  });
});
