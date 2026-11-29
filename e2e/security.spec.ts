import { expect, test, type Page, type Response } from "@playwright/test";
import { e2ePassword } from "./support/env";
import { COMMENTS, PROJECTS, PRS, USERS, type UserKey } from "./support/data";
import { e2eDb, HOME, idOf, LOGIN_FAILED, loginAs, logout, submitLogin, TOO_MANY_ATTEMPTS } from "./support/helpers";

/** The "not found" page every role area shows for unknown OR hidden records. */
async function expectNotFound(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/not found/i);
}

test.describe("Login", () => {
  test("a wrong role is rejected with the same generic message as a wrong password", async ({ page }) => {
    // Right email + right password, but the wrong role
    await submitLogin(page, { email: USERS.dev.email, password: e2ePassword(), role: "ADMIN" });
    await expect(page.getByRole("alert")).toHaveText(LOGIN_FAILED);
    const wrongRoleMessage = await page.getByRole("alert").innerText();
    await expect(page).toHaveURL("/login");

    // Right email + right role, but the wrong password
    await submitLogin(page, { email: USERS.reviewer.email, password: "not-the-password", role: "REVIEWER" });
    await expect(page.getByRole("alert")).toHaveText(LOGIN_FAILED);
    expect(await page.getByRole("alert").innerText()).toBe(wrongRoleMessage);

    // Unknown email: the same message too
    await submitLogin(page, { email: "nobody@example.test", password: "whatever-123", role: "DEVELOPER" });
    expect(await page.getByRole("alert").innerText()).toBe(wrongRoleMessage);
  });

  test("rate limiting: after 5 failures the next try is refused with a generic message", async ({ page }) => {
    const user = USERS.rateLimited;
    for (let i = 1; i <= 5; i++) {
      await submitLogin(page, { email: user.email, password: `wrong-password-${i}`, role: user.role });
      await expect(page.getByRole("alert")).toHaveText(LOGIN_FAILED);
    }
    // 6th attempt, even with the RIGHT password: refused, and no hint about the account
    await submitLogin(page, { email: user.email, password: e2ePassword(), role: user.role });
    await expect(page.getByRole("alert")).toHaveText(TOO_MANY_ATTEMPTS);
    await expect(page).toHaveURL("/login");
    // ...and an email that does not exist gets exactly the same treatment
    for (let i = 1; i <= 6; i++) {
      await submitLogin(page, { email: "ghost@example.test", password: `wrong-${i}-pass`, role: "DEVELOPER" });
    }
    await expect(page.getByRole("alert")).toHaveText(TOO_MANY_ATTEMPTS);
    // The limit is per email: other accounts can still log in
    await loginAs(page, "dev");
  });
});

test.describe("Role areas", () => {
  for (const key of ["dev", "reviewer"] as const) {
    test(`${USERS[key].role} opening /admin URLs is redirected and sees no admin data`, async ({ page }) => {
      await loginAs(page, key);
      for (const path of ["/admin/dashboard", "/admin/users", "/admin/settings", "/admin/settings/categories", "/admin/developers"]) {
        const response = await page.goto(path);
        await expect(page, path).toHaveURL(HOME[USERS[key].role]!);
        const html = (await response?.text()) ?? "";
        expect(html, path).not.toContain(USERS.admin.email);
        expect(html, path).not.toContain("User Management");
        await expect(page.getByRole("heading", { name: "User Management" })).toHaveCount(0);
      }
    });
  }

  test("changing the URL to another role's area cannot bypass authorization", async ({ page }) => {
    await loginAs(page, "dev");
    const omarPr = await idOf("pullRequest", PRS.omarAlpha);
    for (const path of ["/reviewer/dashboard", "/reviewer/projects", `/reviewer/pull-requests/${omarPr}`, `/admin/pull-requests/${omarPr}`]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(HOME.DEVELOPER!);
    }
    await expect(page.getByText(COMMENTS.omarAlphaSecret)).toHaveCount(0);

    await logout(page);
    await loginAs(page, "admin");
    await page.goto("/developer/dashboard");
    await expect(page).toHaveURL(HOME.ADMIN!);
  });

  test("logged-out users are sent to /login for every area", async ({ page }) => {
    for (const path of ["/admin/dashboard", "/developer/feedback", "/reviewer/projects", "/admin/users"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL("/login");
    }
  });
});

test.describe("Logout", () => {
  test("after logout, protected pages redirect to /login and Back shows no data", async ({ page }) => {
    await loginAs(page, "dev");
    await page.goto("/developer/feedback");
    await expect(page.getByText(COMMENTS.danaOpen).first()).toBeVisible();

    await logout(page);
    await page.goBack();
    await expect(page).toHaveURL("/login");
    await expect(page.getByText(COMMENTS.danaOpen)).toHaveCount(0);
    await expect(page.getByText(USERS.dev.email)).toHaveCount(0);

    for (const path of ["/developer/dashboard", "/developer/feedback", "/developer/profile"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL("/login");
    }
  });
});

test.describe("Records you may not see", () => {
  test("a developer cannot read another developer's PRs, profile or feedback", async ({ page }) => {
    await loginAs(page, "dev");
    const omarId = await idOf("user", USERS.otherDev.email);
    const omarPr = await idOf("pullRequest", PRS.omarAlpha);
    const betaId = await idOf("project", PROJECTS.beta);

    await page.goto(`/developer/pull-requests/${omarPr}`);
    await expectNotFound(page);
    await expect(page.getByText(COMMENTS.omarAlphaSecret)).toHaveCount(0);

    await page.goto(`/developer/projects/${betaId}`);
    await expectNotFound(page);

    // there is no developer route for other people's profiles...
    await page.goto(`/developer/developers/${omarId}`);
    await expect(page.getByText(USERS.otherDev.email)).toHaveCount(0);
    // ...and the feedback page ignores a developerId in the URL
    await page.goto(`/developer/feedback?developerId=${omarId}`);
    await expect(page.getByText(COMMENTS.danaOpen).first()).toBeVisible();
    await expect(page.getByText(COMMENTS.omarAlphaSecret)).toHaveCount(0);
    await expect(page.getByText(COMMENTS.betaSecret)).toHaveCount(0);
  });

  test("a reviewer cannot read a project they are not a member of", async ({ page }) => {
    await loginAs(page, "reviewer");
    const betaId = await idOf("project", PROJECTS.beta);
    const betaPr = await idOf("pullRequest", PRS.omarBeta);
    const omarId = await idOf("user", USERS.otherDev.email);

    await page.goto(`/reviewer/projects/${betaId}`);
    await expectNotFound(page);
    await page.goto(`/reviewer/pull-requests/${betaPr}`);
    await expectNotFound(page);
    await expect(page.getByText(COMMENTS.betaSecret)).toHaveCount(0);

    // Omar shares Alpha with Riley: only Alpha data may be shown on his profile
    await page.goto(`/reviewer/developers/${omarId}`);
    await expect(page.getByRole("heading", { level: 1, name: USERS.otherDev.name })).toBeVisible();
    await expect(page.getByText(PROJECTS.beta)).toHaveCount(0);
    await expect(page.getByText(COMMENTS.betaSecret)).toHaveCount(0);
  });
});

test.describe("Access ends on the next request", () => {
  test("a deleted user loses access", async ({ page }) => {
    await loginAs(page, "doomed");
    await e2eDb().user.delete({ where: { email: USERS.doomed.email } });
    await page.goto("/developer/feedback");
    await expect(page).toHaveURL("/login");
    // the stale cookie was cleared: still logged out afterwards
    await page.goto("/developer/dashboard");
    await expect(page).toHaveURL("/login");
  });

  test("a user whose role changed loses the old session", async ({ page }) => {
    await loginAs(page, "roleChange");
    await e2eDb().user.update({ where: { email: USERS.roleChange.email }, data: { role: "DEVELOPER" } });
    await page.goto("/reviewer/projects");
    await expect(page).toHaveURL("/login");
    await page.goto("/developer/dashboard");
    await expect(page).toHaveURL("/login");
  });

  test("/session-ended does not log out a valid session", async ({ page }) => {
    await loginAs(page, "reviewer");
    await page.goto("/session-ended");
    await expect(page).toHaveURL(HOME.REVIEWER!);
    await page.goto("/reviewer/projects");
    await expect(page).toHaveURL("/reviewer/projects");
  });
});

test.describe("passwordHash never leaves the server", () => {
  const PAGES: Record<"admin" | "dev" | "reviewer", string[]> = {
    admin: [
      "/admin/dashboard", "/admin/projects", "/admin/developers", "/admin/reviewers", "/admin/pull-requests",
      "/admin/review-feedback", "/admin/recurring-issues", "/admin/learning-resources", "/admin/team-insights",
      "/admin/users", "/admin/settings", "/admin/settings/categories", "/admin/pull-requests/new",
    ],
    dev: [
      "/developer/dashboard", "/developer/projects", "/developer/pull-requests", "/developer/feedback",
      "/developer/recurring-issues", "/developer/learning-resources", "/developer/progress", "/developer/profile",
    ],
    reviewer: [
      "/reviewer/dashboard", "/reviewer/projects", "/reviewer/pull-requests", "/reviewer/review-feedback",
      "/reviewer/recurring-issues", "/reviewer/team-insights", "/reviewer/profile",
    ],
  };
  const LEAK = /passwordHash|\$2[aby]\$\d{2}\$/;

  for (const key of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
    test(`no page, response or props contain it (${USERS[key].role})`, async ({ page }) => {
      const leaks: string[] = [];
      const checked: Promise<void>[] = [];
      page.on("response", (response: Response) => {
        const type = response.headers()["content-type"] ?? "";
        if (!/html|json|text\/x-component|javascript|text\/plain/.test(type)) return;
        checked.push(
          response.text().then(
            (body) => { if (LEAK.test(body)) leaks.push(response.url()); },
            () => undefined // redirects have no body
          )
        );
      });

      await loginAs(page, key as UserKey);
      const projectId = await idOf("project", PROJECTS.alpha);
      const prId = await idOf("pullRequest", PRS.danaTwo);
      const base = HOME[USERS[key].role]!.replace("/dashboard", "");
      const details = [`${base}/projects/${projectId}`, `${base}/pull-requests/${prId}`];
      if (key !== "dev") details.push(`${base}/developers/${await idOf("user", USERS.dev.email)}`);

      for (const path of [...PAGES[key], ...details]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
        const html = await page.content();
        expect(LEAK.test(html), `${path} HTML`).toBe(false);
      }
      // Client-side navigation fetches RSC payloads (props) too
      await page.goto(HOME[USERS[key].role]!);
      for (const link of await page.getByRole("navigation", { name: "Main" }).getByRole("link").all()) {
        await link.click();
        await page.waitForLoadState("networkidle");
      }
      await Promise.all(checked);
      expect(leaks).toEqual([]);
      expect(checked.length).toBeGreaterThan(10);
    });
  }
});
