import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { e2ePassword } from "./support/env";
import { PRS, USERS } from "./support/data";
import { chooseRole, HOME, idOf, loginAs } from "./support/helpers";

/**
 * Automated accessibility checks with axe-core (WCAG 2.0/2.1 A + AA rules and
 * best practices): labels on inputs, color contrast, heading order, landmarks,
 * names on buttons and links, valid ARIA, ...
 * axe cannot judge everything (e.g. whether a label is MEANINGFUL), so the
 * README lists the manual checks too.
 */
async function expectNoAxeViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join("\n    ")}`
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

/** Opens every sidebar link (this also proves every nav link works) and scans each page. */
async function scanAllNavPages(page: Page) {
  const nav = page.getByRole("navigation", { name: "Main" });
  const hrefs = await nav.getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(5);
  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response?.status(), href).toBe(200);
    await expect(page).toHaveURL(href);
    await expect(page.getByRole("heading", { level: 1 }), href).toBeVisible();
    await expectNoAxeViolations(page, href);
  }
}

test.describe("Accessibility (axe)", () => {
  test("login page", async ({ page }) => {
    await page.goto("/login");
    await expectNoAxeViolations(page, "/login (no role chosen)");
    await chooseRole(page, "DEVELOPER");
    await expectNoAxeViolations(page, "/login (form open)");
    // an error message is announced and still accessible
    await page.getByRole("button", { name: "Sign in" }).click();
    await expectNoAxeViolations(page, "/login (validation errors)");
  });

  test("every admin page", async ({ page }) => {
    await loginAs(page, "admin");
    await scanAllNavPages(page);
    for (const path of ["/admin/settings/categories", "/admin/pull-requests/new", `/admin/pull-requests/${await idOf("pullRequest", PRS.danaTwo)}`]) {
      await page.goto(path);
      await expectNoAxeViolations(page, path);
    }
    // forms that open on demand
    await page.goto("/admin/users");
    await page.getByRole("button", { name: "New user" }).click();
    await expectNoAxeViolations(page, "/admin/users (new user form)");
  });

  test("every developer page", async ({ page }) => {
    await loginAs(page, "dev");
    await scanAllNavPages(page);
    await page.goto(`/developer/pull-requests/${await idOf("pullRequest", PRS.danaOne)}`);
    // wait for the streamed page (incl. the GitHub card), like scanAllNavPages does
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PRS.danaOne) })).toBeVisible();
    await expect(page.getByText("Not on GitHub", { exact: true })).toBeVisible();
    await expectNoAxeViolations(page, "developer PR detail");
    await page.goto("/developer/pull-requests/does-not-exist");
    await expectNoAxeViolations(page, "not found page");
  });

  test("every reviewer page", async ({ page }) => {
    await loginAs(page, "reviewer");
    await scanAllNavPages(page);
    await page.goto(`/reviewer/pull-requests/${await idOf("pullRequest", PRS.danaThree)}`);
    // wait for the streamed page, like scanAllNavPages does, before scanning
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(PRS.danaThree) })).toBeVisible();
    await expectNoAxeViolations(page, "reviewer PR detail (comment form)");
  });
});

test.describe("Keyboard only", () => {
  test("log in, skip to content and move through the navigation without a mouse", async ({ page }) => {
    const user = USERS.keyboard;
    await page.goto("/login");
    await expect(page.getByRole("radio", { name: /^Admin\b/ })).toBeVisible();

    // Tab to the role choice; arrow keys move between radio buttons
    await expect(async () => {
      await page.locator("body").focus();
      await page.keyboard.press("Tab");
      await expect(page.getByRole("radio", { name: /^Admin\b/ })).toBeFocused({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: /^Developer\b/ })).toBeChecked();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expectVisibleFocus(page);

    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Email")).toBeFocused();
    await expectVisibleFocus(page);
    await page.keyboard.type(user.email);
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
    await page.keyboard.type(e2ePassword());
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(HOME.DEVELOPER!);

    // First Tab: the "Skip to content" link, visible when focused
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();

    // Tab to "My Pull Requests" in the sidebar and open it with Enter
    const target = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Pull Requests" });
    for (let i = 0; i < 15 && !(await target.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
      await expectVisibleFocus(page);
    }
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/developer/pull-requests");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});

/** The focused element must show a focus indicator (outline or ring/box-shadow). */
async function expectVisibleFocus(page: Page) {
  const style = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    // radio buttons are visually hidden: the ring is drawn on their label card
    const target = el.matches("input[type=radio]") ? (el.closest("label") ?? el) : el;
    const css = getComputedStyle(target);
    return { outline: css.outlineStyle !== "none" && css.outlineWidth !== "0px", shadow: css.boxShadow !== "none" };
  });
  expect(style, "something is focused").not.toBeNull();
  expect(style!.outline || style!.shadow, "focused element has a visible focus indicator").toBe(true);
}
