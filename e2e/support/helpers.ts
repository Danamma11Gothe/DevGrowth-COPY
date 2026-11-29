import { expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { assertE2eDatabase, e2ePassword } from "./env";
import { USERS, type UserKey } from "./data";

const ROLE_RADIO: Record<string, RegExp> = {
  ADMIN: /^Admin\b/,
  DEVELOPER: /^Developer\b/,
  REVIEWER: /^Reviewer\b/,
};
export const HOME: Record<string, string> = {
  ADMIN: "/admin/dashboard",
  DEVELOPER: "/developer/dashboard",
  REVIEWER: "/reviewer/dashboard",
};

/** The messages a user sees (copied from the app on purpose: tests check the real text). */
export const LOGIN_FAILED = "Invalid email, password or role for this account.";
export const TOO_MANY_ATTEMPTS = "Too many attempts. Try again later.";

/**
 * Fills in the real login form like a person would.
 * The email/password fields only appear after a role is chosen.
 */
export async function submitLogin(
  page: Page,
  { email, password, role }: { email: string; password: string; role: string }
): Promise<void> {
  await page.goto("/login");
  await chooseRole(page, role);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/**
 * Clicks a role card, like a person would. (The radio inside is visually hidden;
 * the card is what you click.) Retries until React shows the email field.
 */
export async function chooseRole(page: Page, role: string): Promise<void> {
  const card = page.locator("label").filter({ has: page.getByRole("radio", { name: ROLE_RADIO[role] }) });
  await expect(async () => {
    await card.click();
    await expect(page.getByLabel("Email")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

/** Logs in as one of the seeded users and waits for their dashboard. */
export async function loginAs(page: Page, key: UserKey): Promise<void> {
  const user = USERS[key];
  await submitLogin(page, { email: user.email, password: e2ePassword(), role: user.role });
  await expect(page).toHaveURL(HOME[user.role]!);
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

/** The sidebar link names, in order. */
export async function navLabels(page: Page): Promise<string[]> {
  return page.getByRole("navigation", { name: "Main" }).getByRole("link").allInnerTexts();
}

let client: PrismaClient | undefined;

/**
 * Direct database access for checks and for setting up "what if" situations
 * (deleting a user, changing a role behind the user's back).
 * Guarded: refuses to open anything but prisma/e2e.db.
 */
export function e2eDb(): PrismaClient {
  assertE2eDatabase();
  client ??= new PrismaClient();
  return client;
}

export async function idOf(kind: "user" | "project" | "pullRequest", name: string): Promise<string> {
  const db = e2eDb();
  if (kind === "user") return (await db.user.findUniqueOrThrow({ where: { email: name } })).id;
  if (kind === "project") return (await db.project.findUniqueOrThrow({ where: { name } })).id;
  return (await db.pullRequest.findFirstOrThrow({ where: { title: name } })).id;
}
