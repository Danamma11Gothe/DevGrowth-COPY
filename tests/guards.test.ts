import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";

// Only the two outside dependencies are mocked: the Auth.js session reader and
// Next's redirect(). The database lookup is real (test.db).
const session = vi.hoisted(() => ({
  current: null as null | { user: { id: string; role: Role } },
}));
vi.mock("@/auth/auth", () => ({ auth: async () => session.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

import { makeUser, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { requireRole, requireUser } from "@/authorization/guards";

beforeEach(async () => {
  await resetDb();
  session.current = null;
});

describe("requireUser", () => {
  it("redirects to /login when there is no session", async () => {
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("returns the user loaded from the database, without the password hash", async () => {
    const dev = await makeUser("DEVELOPER", "Dana");
    session.current = { user: { id: dev.id, role: "DEVELOPER" } };
    const user = await requireUser();
    expect(user).toMatchObject({ id: dev.id, name: "Dana", role: "DEVELOPER" });
    expect(user).not.toHaveProperty("passwordHash");
  });

  it("ends the session when the user was deleted after logging in", async () => {
    const dev = await makeUser("DEVELOPER");
    session.current = { user: { id: dev.id, role: "DEVELOPER" } };
    await db.user.delete({ where: { id: dev.id } });
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT:/session-ended");
  });

  it("ends the session when the role was changed in the database", async () => {
    const dev = await makeUser("DEVELOPER");
    session.current = { user: { id: dev.id, role: "DEVELOPER" } };
    await db.user.update({ where: { id: dev.id }, data: { role: "REVIEWER" } });
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT:/session-ended");
  });
});

describe("role change takes effect on the next request", () => {
  it("after an admin changes a user's role, that user's old session is ended", async () => {
    const { changeUserRole } = await import("@/services/account.service");
    const admin = await makeUser("ADMIN");
    const reviewer = await makeUser("REVIEWER");
    session.current = { user: { id: reviewer.id, role: "REVIEWER" } }; // logged in as reviewer
    await expect(requireRole(["REVIEWER"])).resolves.toMatchObject({ id: reviewer.id });

    await changeUserRole(admin, { userId: reviewer.id, role: "DEVELOPER" });

    // same (old) cookie, next request:
    await expect(requireRole(["REVIEWER"])).rejects.toThrow("NEXT_REDIRECT:/session-ended");
  });
});

describe("requireRole", () => {
  it("lets an allowed role through", async () => {
    const admin = await makeUser("ADMIN");
    session.current = { user: { id: admin.id, role: "ADMIN" } };
    await expect(requireRole(["ADMIN"])).resolves.toMatchObject({ id: admin.id });
  });

  it.each([
    ["DEVELOPER", "/developer/dashboard"],
    ["REVIEWER", "/reviewer/dashboard"],
  ] as const)("sends a %s to their own home (%s) when the role is not allowed", async (role, home) => {
    const user = await makeUser(role);
    session.current = { user: { id: user.id, role } };
    await expect(requireRole(["ADMIN"])).rejects.toThrow(`NEXT_REDIRECT:${home}`);
  });

  it("an admin is not allowed into a developer-only area", async () => {
    const admin = await makeUser("ADMIN");
    session.current = { user: { id: admin.id, role: "ADMIN" } };
    await expect(requireRole(["DEVELOPER"])).rejects.toThrow("NEXT_REDIRECT:/admin/dashboard");
  });

  it("redirects to /login with no session", async () => {
    await expect(requireRole(["ADMIN"])).rejects.toThrow("NEXT_REDIRECT:/login");
  });
});
