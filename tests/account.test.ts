import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/auth/password";
import { changePasswordSchema } from "@/validations/developer.schema";
import { changeOwnPassword, changeUserRole } from "@/services/account.service";
import { updateUser } from "@/services/developer.service";
import { changeOwnPasswordAction, changeUserRoleAction } from "@/actions/account.actions";
import { updateUserAction } from "@/actions/developer.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const PASSWORD = "current-pass-1";

/** A user with a REAL bcrypt hash (needed for password checks). */
async function userWithPassword(role: "ADMIN" | "DEVELOPER" | "REVIEWER" = "DEVELOPER") {
  const user = await makeUser(role);
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(PASSWORD) } });
  const { email, name } = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  return { ...user, email, name };
}

describe("email change requires the current password (D4)", () => {
  it("name-only edits do not need a password", async () => {
    const me = await userWithPassword();
    const updated = await updateUser(me, { id: me.id, name: "Renamed", email: me.email });
    expect(updated.name).toBe("Renamed");
  });

  it("changing your own email without a password is refused with a field error", async () => {
    const me = await userWithPassword();
    setActor(me);
    const result = await updateUserAction({ id: me.id, name: me.name, email: "new@test.local" });
    expect(result).toEqual({
      success: false,
      error: "Enter your current password to change your email.",
      fieldErrors: { currentPassword: ["Enter your current password to change your email."] },
    });
  });

  it("a wrong password is refused; the right one works", async () => {
    const me = await userWithPassword();
    await expect(
      updateUser(me, { id: me.id, name: me.name, email: "new@test.local", currentPassword: "wrong-pass" })
    ).rejects.toThrow("Your current password is incorrect.");
    const updated = await updateUser(me, { id: me.id, name: me.name, email: "NEW@test.local".toLowerCase(), currentPassword: PASSWORD });
    expect(updated.email).toBe("new@test.local");
  });

  it("an admin changing ANOTHER user's email does not need a password", async () => {
    const admin = await userWithPassword("ADMIN");
    const dev = await makeUser("DEVELOPER");
    const updated = await updateUser(admin, { id: dev.id, name: "Dev", email: "changed@test.local" });
    expect(updated.email).toBe("changed@test.local");
  });

  it("an admin changing THEIR OWN email does need it", async () => {
    const admin = await userWithPassword("ADMIN");
    await expect(updateUser(admin, { id: admin.id, name: admin.name, email: "a2@test.local" })).rejects.toThrow(
      /current password/
    );
  });
});

describe("change own password", () => {
  it("validates the form: length and matching confirmation", () => {
    const r = changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "new-pass-1", confirmPassword: "different" });
    expect(r.error?.issues).toEqual([expect.objectContaining({ path: ["confirmPassword"], message: "The two new passwords do not match." })]);
    expect(changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "short", confirmPassword: "short" }).success).toBe(false);
  });

  it("requires the correct current password", async () => {
    const me = await userWithPassword();
    await expect(
      changeOwnPassword(me, { currentPassword: "wrong", newPassword: "new-pass-1", confirmPassword: "new-pass-1" })
    ).rejects.toThrow("Your current password is incorrect.");
  });

  it("rejects reusing the same password", async () => {
    const me = await userWithPassword();
    await expect(
      changeOwnPassword(me, { currentPassword: PASSWORD, newPassword: PASSWORD, confirmPassword: PASSWORD })
    ).rejects.toThrow(/different from the current one/);
  });

  it("stores a new bcrypt hash", async () => {
    const me = await userWithPassword();
    await changeOwnPassword(me, { currentPassword: PASSWORD, newPassword: "brand-new-pass", confirmPassword: "brand-new-pass" });
    const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: me.id } });
    expect(await verifyPassword("brand-new-pass", passwordHash)).toBe(true);
    expect(await verifyPassword(PASSWORD, passwordHash)).toBe(false);
  });

  it("the action uses the session user and puts the error under the field", async () => {
    const me = await userWithPassword();
    setActor(me);
    const result = await changeOwnPasswordAction({ currentPassword: "nope", newPassword: "new-pass-1", confirmPassword: "new-pass-1" });
    expect(result.success === false && result.fieldErrors?.currentPassword).toEqual(["Your current password is incorrect."]);
  });
});

describe("change a user's role (admin)", () => {
  it("admin changes a reviewer into a developer", async () => {
    const admin = await makeUser("ADMIN");
    const reviewer = await makeUser("REVIEWER");
    expect((await changeUserRole(admin, { userId: reviewer.id, role: "DEVELOPER" })).role).toBe("DEVELOPER");
  });

  it("an admin cannot change their own role", async () => {
    const admin = await makeUser("ADMIN");
    await expect(changeUserRole(admin, { userId: admin.id, role: "DEVELOPER" })).rejects.toThrow(
      "You cannot change your own role."
    );
  });

  it("the last admin can never be demoted", async () => {
    const admin = await makeUser("ADMIN");
    const otherAdmin = await makeUser("ADMIN");
    // two admins: demoting one is fine
    await changeUserRole(admin, { userId: otherAdmin.id, role: "REVIEWER" });
    // simulate a stale actor: the only remaining admin is `admin`; a second (now non-)admin tries via the service
    const lastAdminCheck = changeUserRole({ id: otherAdmin.id, role: "ADMIN" }, { userId: admin.id, role: "DEVELOPER" });
    await expect(lastAdminCheck).rejects.toThrow("You cannot demote the last admin.");
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe("ADMIN");
  });

  it("a developer who owns pull requests must stay a developer", async () => {
    const { admin, dev, project } = await makeWorld();
    await makePullRequest(project.id, dev.id);
    await expect(changeUserRole(admin, { userId: dev.id, role: "REVIEWER" })).rejects.toThrow(/must stay a developer/);
  });

  it("promoting to admin removes project memberships", async () => {
    const { admin, reviewer } = await makeWorld();
    await changeUserRole(admin, { userId: reviewer.id, role: "ADMIN" });
    expect(await db.projectMember.count({ where: { userId: reviewer.id } })).toBe(0);
  });

  it("non-admins cannot change roles; unknown users are 'not found'", async () => {
    const admin = await makeUser("ADMIN");
    const reviewer = await makeUser("REVIEWER");
    const dev = await makeUser("DEVELOPER");
    await expect(changeUserRole(reviewer, { userId: dev.id, role: "ADMIN" })).rejects.toThrow("Only admins can change roles.");
    await expect(changeUserRole(admin, { userId: "missing", role: "ADMIN" })).rejects.toThrow("User was not found.");
  });

  it("the action is admin-only and validates the role", async () => {
    const dev = await makeUser("DEVELOPER");
    setActor(dev);
    await expect(changeUserRoleAction({ userId: dev.id, role: "ADMIN" })).rejects.toThrow(/NEXT_REDIRECT/);
    setActor(await makeUser("ADMIN"));
    const bad = await changeUserRoleAction({ userId: dev.id, role: "OWNER" });
    expect(bad.success === false && bad.fieldErrors?.role).toEqual(["Choose a valid role."]);
  });
});
