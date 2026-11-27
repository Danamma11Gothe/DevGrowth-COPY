import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makeComment, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { verifyPassword } from "@/auth/password";
import { createUserSchema } from "@/validations/developer.schema";
import { createUser, getUserProfile, listUsers, updateUser } from "@/services/developer.service";
import { createUserAction, getUserProfileAction, updateUserAction } from "@/actions/developer.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const validInput = {
  name: "  Dana Dev ",
  email: "  Dana.Dev@Example.COM ",
  password: "correct horse",
  role: "DEVELOPER" as const,
};

describe("user validation", () => {
  it("trims the name and lower-cases the email", () => {
    expect(createUserSchema.parse(validInput)).toMatchObject({
      name: "Dana Dev",
      email: "dana.dev@example.com",
    });
  });

  it("rejects ADMIN as a role for created users", () => {
    const result = createUserSchema.safeParse({ ...validInput, role: "ADMIN" });
    expect(result.error?.issues[0]?.message).toBe("Choose Developer or Reviewer.");
  });

  it("reports every invalid field", () => {
    const result = createUserSchema.safeParse({ name: "", email: "x", password: "1" });
    const paths = result.error?.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["name", "email", "password", "role"]));
  });
});

describe("user service", () => {
  it("admin creates a developer with a hashed password and no hash in the result", async () => {
    const admin = await makeUser("ADMIN");
    const user = await createUser(admin, createUserSchema.parse(validInput));
    expect(user).toMatchObject({ name: "Dana Dev", email: "dana.dev@example.com", role: "DEVELOPER" });
    expect(user).not.toHaveProperty("passwordHash");

    const stored = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).not.toBe("correct horse");
    expect(await verifyPassword("correct horse", stored.passwordHash)).toBe(true);
  });

  it("admin can create a reviewer the same way", async () => {
    const admin = await makeUser("ADMIN");
    const user = await createUser(admin, createUserSchema.parse({ ...validInput, role: "REVIEWER" }));
    expect(user.role).toBe("REVIEWER");
  });

  it("rejects a duplicate email, even with different casing", async () => {
    const admin = await makeUser("ADMIN");
    await createUser(admin, createUserSchema.parse(validInput));
    const again = createUserSchema.parse({ ...validInput, email: "DANA.DEV@example.com" });
    await expect(createUser(admin, again)).rejects.toThrow("A user with this email already exists.");
  });

  it("non-admins cannot create users", async () => {
    const reviewer = await makeUser("REVIEWER");
    await expect(createUser(reviewer, createUserSchema.parse(validInput))).rejects.toThrow(
      "Only admins can create users."
    );
  });

  it("a developer can edit their own profile but not another developer's", async () => {
    const dev = await makeUser("DEVELOPER");
    const other = await makeUser("DEVELOPER");
    // only the name can be edited; "email can't be changed" is tested in account.test.ts
    const me = await updateUser(dev, { id: dev.id, name: "New Name" });
    expect(me.name).toBe("New Name");
    await expect(updateUser(dev, { id: other.id, name: "Hacked" })).rejects.toThrow(
      "You can only edit your own profile."
    );
    expect((await db.user.findUniqueOrThrow({ where: { id: other.id } })).name).not.toBe("Hacked");
  });

  // Replaces "…; duplicate email is rejected": an update can no longer set an
  // email at all, so it can't collide with another user's email either.
  it("admin edit of a missing user returns 'not found'; another user's email in the update is ignored", async () => {
    const admin = await makeUser("ADMIN");
    const dev = await makeUser("DEVELOPER");
    await expect(updateUser(admin, { id: "missing", name: "X" })).rejects.toThrow("User was not found.");

    const adminEmail = (await db.user.findUniqueOrThrow({ where: { id: admin.id } })).email;
    const devEmail = (await db.user.findUniqueOrThrow({ where: { id: dev.id } })).email;
    setActor(admin);
    expect(await updateUserAction({ id: dev.id, name: "X", email: adminEmail })).toMatchObject({ success: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: dev.id } })).email).toBe(devEmail);
  });

  it("profile shows PR count and feedback history", async () => {
    const { admin, reviewer, dev, project, category } = await makeWorld();
    const pr1 = await makePullRequest(project.id, dev.id);
    const pr2 = await makePullRequest(project.id, dev.id);
    await makeComment(pr1.id, reviewer.id, category.id);
    await makeComment(pr2.id, reviewer.id, category.id);

    const profile = await getUserProfile(admin, dev.id);
    expect(profile.pullRequestCount).toBe(2);
    expect(profile.feedbackHistory).toHaveLength(2);
    expect(profile.projects).toEqual([{ id: project.id, name: project.name }]);
    expect(JSON.stringify(profile)).not.toContain("passwordHash");
  });

  it("profile visibility: self, admin, reviewer sharing a project — nobody else", async () => {
    const { admin, reviewer, dev, otherDev, outsiderReviewer } = await makeWorld();
    await expect(getUserProfile(dev, dev.id)).resolves.toBeTruthy();
    await expect(getUserProfile(admin, dev.id)).resolves.toBeTruthy();
    await expect(getUserProfile(reviewer, dev.id)).resolves.toBeTruthy();
    // Denied as "not found" so the existence of the user is never confirmed (D6).
    await expect(getUserProfile(otherDev, dev.id)).rejects.toThrow("User was not found.");
    await expect(getUserProfile(outsiderReviewer, dev.id)).rejects.toThrow("User was not found.");
    await expect(getUserProfile(admin, "missing")).rejects.toThrow("User was not found.");
  });

  it("listUsers is admin-only and can filter by role", async () => {
    const { admin, dev } = await makeWorld();
    expect((await listUsers(admin, "DEVELOPER")).every((u) => u.role === "DEVELOPER")).toBe(true);
    await expect(listUsers(dev)).rejects.toThrow("Only admins can list users.");
  });
});

describe("user actions", () => {
  it("createUserAction validates on the server", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createUserAction({ ...validInput, email: "bad" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.fieldErrors?.email).toEqual(["Enter a valid email address."]);
  });

  it("createUserAction rejects non-admins at the guard", async () => {
    setActor(await makeUser("DEVELOPER"));
    await expect(createUserAction(validInput)).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("updateUserAction stops a developer editing someone else", async () => {
    const dev = await makeUser("DEVELOPER");
    const other = await makeUser("DEVELOPER");
    setActor(dev);
    expect(await updateUserAction({ id: other.id, name: "X", email: "x@test.local" })).toEqual({
      success: false,
      error: "You can only edit your own profile.",
    });
  });

  it("getUserProfileAction returns the caller's own profile", async () => {
    const dev = await makeUser("DEVELOPER");
    setActor(dev);
    const result = await getUserProfileAction({ userId: dev.id });
    expect(result.success && result.data.id).toBe(dev.id);
  });
});
