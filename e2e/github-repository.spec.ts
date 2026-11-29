import { expect, test } from "@playwright/test";
import { PROJECTS, USERS } from "./support/data";
import { e2eDb, loginAs } from "./support/helpers";

/**
 * GitHub repository URL on projects (storage + display only):
 * admin creates/edits it, assigns a developer, the developer sees a link in
 * My Projects that opens the repository in a new tab.
 */
const PROJECT = "E2E BuildPulse";
const REPO = "https://github.com/company/buildpulse";
const REPO_V2 = "https://github.com/company/buildpulse-v2";

test.describe("GitHub repository on projects", () => {
  test.describe.configure({ mode: "serial" });

  test.afterAll(async () => {
    // Leave the shared e2e data as other specs expect it (memberships cascade).
    await e2eDb().project.deleteMany({ where: { name: PROJECT } });
  });

  test("admin creates a project with a repository URL, edits it and assigns a developer", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/admin/projects");
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByLabel("Project name").fill(PROJECT);

    // invalid URL: clear error, nothing saved
    const urlField = page.getByLabel("GitHub Repository URL (optional)");
    await urlField.fill("https://gitlab.com/company/buildpulse");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByText("Enter a GitHub repository URL like https://github.com/owner/repository")).toBeVisible();
    expect(await e2eDb().project.count({ where: { name: PROJECT } })).toBe(0);

    await urlField.fill(REPO);
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/admin\/projects\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: PROJECT })).toBeVisible();
    expect((await e2eDb().project.findUniqueOrThrow({ where: { name: PROJECT } })).repositoryUrl).toBe(REPO);

    // edit: trailing ".git" is normalised away
    await page.getByRole("button", { name: "Edit project" }).click();
    await expect(page.getByLabel("GitHub Repository URL (optional)")).toHaveValue(REPO);
    await page.getByLabel("GitHub Repository URL (optional)").fill(`${REPO_V2}.git`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Project updated.")).toBeVisible();
    expect((await e2eDb().project.findUniqueOrThrow({ where: { name: PROJECT } })).repositoryUrl).toBe(REPO_V2);

    // assign Dana (developer)
    await page.getByLabel("Add a member").selectOption({ label: `${USERS.dev.name} (Developer)` });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText(`${USERS.dev.name} was added.`)).toBeVisible();
    const project = await e2eDb().project.findUniqueOrThrow({ where: { name: PROJECT }, select: { id: true } });
    const dana = await e2eDb().user.findUniqueOrThrow({ where: { email: USERS.dev.email }, select: { id: true } });
    expect(await e2eDb().projectMember.count({ where: { projectId: project.id, userId: dana.id } })).toBe(1);
  });

  test("admin cannot connect a repository that another project already uses", async ({ page }) => {
    const alpha = await e2eDb().project.update({ where: { name: PROJECTS.alpha }, data: { repositoryUrl: null } });
    await loginAs(page, "admin");
    await page.goto(`/admin/projects/${alpha.id}`);
    await expect(page.getByRole("heading", { level: 1, name: PROJECTS.alpha })).toBeVisible();
    await page.getByRole("button", { name: "Edit project" }).click();
    await page.getByLabel("GitHub Repository URL (optional)").fill("https://github.com/Company/BuildPulse-v2");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText(`This repository is already connected to the project "${PROJECT}". Each project needs its own repository.`)
    ).toBeVisible();
    expect((await e2eDb().project.findUniqueOrThrow({ where: { name: PROJECTS.alpha } })).repositoryUrl).toBeNull();
  });

  test("the assigned developer sees the GitHub link in My Projects and it opens the repository in a new tab", async ({
    page,
    context,
  }) => {
    // Do not depend on github.com being reachable from the test machine.
    await context.route("https://github.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>GitHub stub</title>" })
    );
    await loginAs(page, "dev");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Projects" }).click();
    await expect(page).toHaveURL("/developer/projects");
    await expect(page.getByRole("columnheader", { name: "GitHub Repository" })).toBeVisible();

    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: PROJECT, exact: true }) });
    const link = row.getByRole("link", { name: /GitHub/ });
    await expect(link).toHaveAttribute("href", REPO_V2);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");

    // a project without a repository shows "Not Connected", not a link
    const alphaRow = page.getByRole("row").filter({ has: page.getByRole("link", { name: PROJECTS.alpha, exact: true }) });
    await expect(alphaRow.getByText("Not Connected")).toBeVisible();
    await expect(alphaRow.getByRole("link", { name: /GitHub/ })).toHaveCount(0);

    const [popup] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await popup.waitForLoadState();
    expect(popup.url()).toBe(REPO_V2);
    expect(page.url()).toMatch(/\/developer\/projects$/); // original tab stays put
    await popup.close();

    // New pull request: the repository comes from the selected project
    await page.goto("/developer/pull-requests/new");
    await page.getByLabel("Project").selectOption({ label: PROJECT });
    await expect(page.getByRole("link", { name: /GitHub/ })).toHaveAttribute("href", REPO_V2);
    await page.getByLabel("Project").selectOption({ label: PROJECTS.alpha });
    await expect(page.getByText("Not Connected")).toBeVisible();
    await expect(page.getByRole("link", { name: /GitHub/ })).toHaveCount(0);
  });

  test("a developer who is not assigned does not see the project", async ({ page }) => {
    await loginAs(page, "otherDev");
    await page.goto("/developer/projects");
    await expect(page.getByRole("columnheader", { name: "GitHub Repository" })).toBeVisible();
    await expect(page.getByText(PROJECT)).toHaveCount(0);
  });
});
