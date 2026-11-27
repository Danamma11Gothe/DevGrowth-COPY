import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/auth/password";
import { changePasswordSchema, updateUserSchema } from "@/validations/developer.schema";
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

/** The stored email, read straight from the database. */
async function storedEmail(id: string): Promise<string> {
  return (await db.user.findUniqueOrThrow({ where: { id } })).email;
}

// Replaces the old "email change requires the current password (D4)" tests:
// the email can no longer be changed by anyone, so that rule no longer exists.
describe("email can't be changed; the name still can", () => {
  it("the update schema has no email (or currentPassword): they are dropped", () => {
    const parsed = updateUserSchema.parse({ id: "u1", name: " New Name ", email: "x@test.local", currentPassword: "p" });
    expect(parsed).toEqual({ id: "u1", name: "New Name" });
  });

  it("a user editing themselves: the name changes, the email stays", async () => {
    const me = await userWithPassword();
    setActor(me);
    const result = await updateUserAction({ id: me.id, name: "Renamed", email: "new@test.local" });
    expect(result).toMatchObject({ success: true, data: { name: "Renamed", email: me.email } });
    expect(await storedEmail(me.id)).toBe(me.email);
  });

  it("an admin editing another user: the name changes, the email stays", async () => {
    const admin = await makeUser("ADMIN");
    const dev = await makeUser("DEVELOPER");
    const before = await storedEmail(dev.id);
    setActor(admin);
    const result = await updateUserAction({ id: dev.id, name: "Dev Renamed", email: "changed@test.local" });
    expect(result).toMatchObject({ success: true, data: { name: "Dev Renamed", email: before } });
    expect(await storedEmail(dev.id)).toBe(before);
  });

  it("an admin editing themselves: the email stays", async () => {
    const admin = await userWithPassword("ADMIN");
    setActor(admin);
    expect(await updateUserAction({ id: admin.id, name: "Admin Renamed", email: "a2@test.local" })).toMatchObject({
      success: true,
    });
    expect(await storedEmail(admin.id)).toBe(admin.email);
  });

  it("a forged payload (email + correct current password + extra fields) still changes nothing but the name", async () => {
    const me = await userWithPassword();
    const other = await makeUser("DEVELOPER");
    const otherEmail = await storedEmail(other.id);
    setActor(me);
    const result = await updateUserAction({
      id: me.id,
      name: "Forged",
      email: otherEmail, // even another user's email: ignored, so no conflict either
      currentPassword: PASSWORD,
      role: "ADMIN",
      passwordHash: "x",
    });
    expect(result.success).toBe(true);
    const stored = await db.user.findUniqueOrThrow({ where: { id: me.id } });
    expect(stored).toMatchObject({ name: "Forged", email: me.email, role: "DEVELOPER" });
    expect(await verifyPassword(PASSWORD, stored.passwordHash)).toBe(true);
    expect(JSON.stringify(result)).not.toContain("passwordHash");
  });

  it("the service writes only the name", async () => {
    const me = await userWithPassword();
    const updated = await updateUser(me, { id: me.id, name: "Service Rename" });
    expect(updated).toMatchObject({ name: "Service Rename", email: me.email });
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
