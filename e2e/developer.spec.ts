import { expect, test } from "@playwright/test";
import { COMMENTS, PRS, RESOURCE, USERS } from "./support/data";
import { loginAs, navLabels } from "./support/helpers";

test.describe("Developer", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "dev");
  });

  test("sees their dashboard and only developer navigation (no admin items)", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1, name: `Welcome, ${USERS.dev.name}` })).toBeVisible();
    const labels = await navLabels(page);
    expect(labels).toEqual([
      "Dashboard",
      "My Projects",
      "My Pull Requests",
      "My Review Feedback",
      "Recurring Issues",
      "Learning Resources",
      "My Progress",
      "Profile",
    ]);
    for (const adminOnly of ["User Management", "Settings", "Developers", "Reviewers", "Team Insights"]) {
      expect(labels).not.toContain(adminOnly);
    }
  });

  test("sees only their own pull requests", async ({ page }) => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Pull Requests" }).click();
    await expect(page).toHaveURL("/developer/pull-requests");
    for (const title of [PRS.danaOne, PRS.danaTwo, PRS.danaThree]) {
      await expect(page.getByRole("link", { name: new RegExp(title) }).first()).toBeVisible();
    }
    await expect(page.getByText(PRS.omarAlpha)).toHaveCount(0);
    await expect(page.getByText(PRS.omarBeta)).toHaveCount(0);
  });


  test("sees only their own review feedback", async ({ page }) => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Review Feedback" }).click();
    await expect(page).toHaveURL(/\/developer\/feedback/);
    await expect(page.getByText(COMMENTS.danaOpen).first()).toBeVisible();
    await expect(page.getByText(COMMENTS.omarAlphaSecret)).toHaveCount(0);
    await expect(page.getByText(COMMENTS.betaSecret)).toHaveCount(0);
  });

  test("sees their progress", async ({ page }) => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Progress" }).click();
    await expect(page).toHaveURL("/developer/progress");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Null Safety").first()).toBeVisible();
  });

  test("sees the recurring issue and the matching learning recommendation", async ({ page }) => {
    await page.goto("/developer/recurring-issues");
    await expect(page.getByText("Null Safety").first()).toBeVisible();
    await expect(page.getByText(USERS.otherDev.name)).toHaveCount(0);

    await page.goto("/developer/learning-resources");
    // the innermost box that holds BOTH the "Recommended for you" heading and the resource link (the card)
    const recommended = page
      .locator("div")
      .filter({ has: page.getByRole("heading", { name: "Recommended for you" }) })
      .filter({ has: page.getByRole("link", { name: new RegExp(RESOURCE.title) }) })
      .last();
    await expect(recommended).toContainText("Null Safety");
    await expect(recommended.getByRole("link", { name: new RegExp(RESOURCE.title) })).toBeVisible();
  });

  test("can dispute an open comment on their own pull request", async ({ page }) => {
    await page.goto("/developer/pull-requests");
    await page.getByRole("link", { name: new RegExp(PRS.danaTwo) }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PRS.danaTwo) })).toBeVisible();

    const comment = page.getByRole("listitem").filter({ hasText: COMMENTS.danaOpen });
    // A developer may only dispute: no Resolve / Not applicable / Edit buttons
    await expect(comment.getByRole("button", { name: "Resolve" })).toHaveCount(0);
    await expect(comment.getByRole("button", { name: "Mark not applicable" })).toHaveCount(0);
    await expect(comment.getByRole("button", { name: "Edit" })).toHaveCount(0);

    await comment.getByRole("button", { name: "Dispute" }).click();
    await expect(page.getByText('Comment marked "Disputed".')).toBeVisible();
    await expect(comment.getByText("Disputed", { exact: true })).toBeVisible();
    await expect(comment.getByRole("button", { name: "Dispute" })).toHaveCount(0);
  });
});
