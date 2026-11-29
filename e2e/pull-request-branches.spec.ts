import { expect, test } from "@playwright/test";
import { PRS, PROJECTS, USERS } from "./support/data";
import { e2eDb, idOf, loginAs } from "./support/helpers";

/**
 * Developer "New pull request": repository from the selected project,
 * From/To branches, and a reviewer chosen from the project's reviewers.
 * Changes made here are undone in afterAll so other specs see the seed data.
 */
const ALPHA_REPO = "https://github.com/e2e/alpha";
const DELTA = "E2E Delta"; // Dana is a member, no reviewers
const DELTA_REPO = "https://github.com/e2e/delta";
const PR_TITLE = "E2E branch PR";

test.describe("Developer: new pull request with branches and reviewer", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    const db = e2eDb();
    await db.project.update({ where: { name: PROJECTS.alpha }, data: { repositoryUrl: ALPHA_REPO } });
    const dana = await db.user.findUniqueOrThrow({ where: { email: USERS.dev.email } });
    await db.project.create({
      data: { name: DELTA, repositoryUrl: DELTA_REPO, members: { create: { userId: dana.id } } },
    });
  });

  test.afterAll(async () => {
    const db = e2eDb();
    await db.pullRequest.deleteMany({ where: { title: PR_TITLE } });
    await db.project.deleteMany({ where: { name: DELTA } });
    await db.project.update({ where: { name: PROJECTS.alpha }, data: { repositoryUrl: null } });
  });

  test("project, repository, branches and reviewer behave as specified", async ({ page }) => {
    await loginAs(page, "dev");
    await page.goto("/developer/pull-requests/new");
    const project = page.getByLabel("Project");
    const repoLink = page.getByRole("link", { name: /GitHub/ });
    const reviewer = page.getByLabel("Assigned Reviewer (optional)");

    // (1) only Dana's projects
    const projectOptions = await project.locator("option").allTextContents();
    expect(projectOptions).toEqual(expect.arrayContaining([PROJECTS.alpha, DELTA]));
    expect(projectOptions).not.toContain(PROJECTS.beta);

    // (2) selecting a project shows its repository (opens in a new tab)
    await project.selectOption({ label: PROJECTS.alpha });
    await expect(repoLink).toHaveAttribute("href", ALPHA_REPO);
    await expect(repoLink).toHaveAttribute("target", "_blank");

    // (6) only Alpha's reviewers: Riley yes, Beta's reviewer no
    const reviewerOptions = await reviewer.locator("option").allTextContents();
    expect(reviewerOptions).toContain(USERS.reviewer.name);
    expect(reviewerOptions).not.toContain(USERS.betaReviewer.name);
    expect(reviewerOptions).not.toContain(USERS.dev.name);

    // (3, 9) changing the project updates the repository, never shows the old one
    await project.selectOption({ label: DELTA });
    await expect(repoLink).toHaveAttribute("href", DELTA_REPO);
    await expect(page.locator(`a[href="${ALPHA_REPO}"]`)).toHaveCount(0);
    // a project without reviewers explains why none can be chosen
    await expect(reviewer).toBeDisabled();
    await expect(page.getByText("This project has no reviewers yet.", { exact: false })).toBeVisible();

    // back to Alpha, fill the form
    await project.selectOption({ label: PROJECTS.alpha });
    await expect(repoLink).toHaveAttribute("href", ALPHA_REPO);
    await page.getByLabel("Title").fill(PR_TITLE);
    await page.getByLabel("Description (optional)").fill("Adds the login form.");

    // (5) same branch is rejected
    await page.getByLabel("From Branch").fill("main");
    await page.getByLabel("To Branch").fill("main");
    await page.getByRole("button", { name: "Create pull request" }).click();
    await expect(page.getByText("From Branch and To Branch must be different.")).toBeVisible();
    expect(await e2eDb().pullRequest.count({ where: { title: PR_TITLE } })).toBe(0);

    // (4) valid branches + reviewer -> saved
    await page.getByLabel("From Branch").fill("feature/login");
    await reviewer.selectOption({ label: USERS.reviewer.name });
    await page.getByRole("button", { name: "Create pull request" }).click();
    // (not just a URL check: "/pull-requests/new" would match /[^/]+$/ too)
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PR_TITLE) })).toBeVisible();
    await expect(page).not.toHaveURL(/\/new$/);
    // GitHub sync is off in e2e: plain success toast, and the PR is "Not on GitHub"
    await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Pull request created.");
    await expect(page.getByText("Not on GitHub", { exact: true })).toBeVisible();

    const saved = await e2eDb().pullRequest.findFirstOrThrow({
      where: { title: PR_TITLE },
      include: { project: true, reviewer: true, developer: true },
    });
    expect(saved).toMatchObject({ sourceBranch: "feature/login", targetBranch: "main", status: "OPEN" });
    expect(saved.project.name).toBe(PROJECTS.alpha);
    expect(saved.developer.email).toBe(USERS.dev.email);
    expect(saved.reviewer?.email).toBe(USERS.reviewer.email);

    // (7) details page
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PR_TITLE) })).toBeVisible();
    await expect(page.getByText("Adds the login form.")).toBeVisible();
    const details = page.locator("dl");
    await expect(details.getByRole("link", { name: PROJECTS.alpha })).toBeVisible();
    await expect(details.getByRole("link", { name: /GitHub/ })).toHaveAttribute("href", ALPHA_REPO);
    await expect(details.getByRole("link", { name: USERS.dev.name })).toBeVisible();
    await expect(details).toContainText(USERS.reviewer.name);
    // shown as: feature/login → main
    await expect(details.locator("code")).toHaveText(["feature/login", "main"]);
    await expect(details).toContainText("feature/login→");
    await expect(page.getByText("Open", { exact: true }).first()).toBeVisible();
  });

  test("(8) an existing pull request without branches still opens", async ({ page }) => {
    await loginAs(page, "dev");
    await page.goto(`/developer/pull-requests/${await idOf("pullRequest", PRS.danaTwo)}`);
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PRS.danaTwo) })).toBeVisible();
    const details = page.locator("dl");
    await expect(details).toContainText("Not recorded");
    await expect(details).toContainText("Not assigned");
  });
});
