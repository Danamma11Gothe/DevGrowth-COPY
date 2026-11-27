import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only the outside world is mocked: the request headers (client IP) and Next's
// redirect(). Hashing and the database (test.db) are real.
const request = vi.hoisted(() => ({ ip: "203.0.113.10" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": request.ip }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
// signIn/signOut are not used by registration; mock Auth.js so it is never initialised.
vi.mock("@/auth/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
// Spy on the REAL hashPassword to prove the duplicate path still hashes.
vi.mock("@/auth/password", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/auth/password")>();
  return { ...real, hashPassword: vi.fn(real.hashPassword) };
});

import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/auth/password";
import { registerAction } from "@/actions/auth.actions";
import { MAX_REGISTRATIONS_PER_HOUR, registrationLimiter, TOO_MANY_ATTEMPTS_MESSAGE } from "@/auth/login-rate-limit";
import { isSelfRegistrationEnabled, registerDeveloper } from "@/services/registration.service";
import {
  REGISTER_FAILED_MESSAGE,
  registerSchema,
  REGISTRATION_CLOSED_MESSAGE,
} from "@/validations/auth.schema";
import { makeUser, resetDb } from "./helpers/db";

const hashSpy = vi.mocked(hashPassword);
const valid = {
  name: "  Nia New ",
  email: "  Nia.New@Example.test ",
  password: "a-good-password",
  confirmPassword: "a-good-password",
};
const SUCCESS = "NEXT_REDIRECT:/login?registered=1";

beforeEach(async () => {
  await resetDb();
  registrationLimiter.reset();
  hashSpy.mockClear();
  request.ip = "203.0.113.10";
  delete process.env.ALLOW_SELF_REGISTRATION;
});
afterEach(() => {
  delete process.env.ALLOW_SELF_REGISTRATION;
});

describe("registerAction: success", () => {
  it("creates a DEVELOPER with a bcrypt hash and no project memberships, then goes to /login?registered=1", async () => {
    await expect(registerAction(valid)).rejects.toThrow(SUCCESS);

    const user = await db.user.findUniqueOrThrow({
      where: { email: "nia.new@example.test" }, // trimmed + lower-cased
      include: { projectMemberships: true },
    });
    expect(user.name).toBe("Nia New");
    expect(user.role).toBe("DEVELOPER");
    expect(user.projectMemberships).toEqual([]);
    expect(user.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(user.passwordHash).not.toContain(valid.password);
    await expect(verifyPassword(valid.password, user.passwordHash)).resolves.toBe(true);
  });

  it("does not sign the new user in", async () => {
    const { signIn } = await import("@/auth/auth");
    await expect(registerAction(valid)).rejects.toThrow(SUCCESS);
    expect(signIn).not.toHaveBeenCalled();
  });
});

describe("registerAction: a forged role never creates a privileged user", () => {
  it.each(["ADMIN", "REVIEWER"])("role: %s in the payload is ignored -> DEVELOPER", async (role) => {
    await expect(
      registerAction({ ...valid, role, isAdmin: true, projectIds: ["x"], passwordHash: "forged" })
    ).rejects.toThrow(SUCCESS);
    const users = await db.user.findMany();
    expect(users).toHaveLength(1);
    expect(users[0]?.role).toBe("DEVELOPER");
    expect(users[0]?.passwordHash).not.toBe("forged");
    expect(await db.user.count({ where: { role: { not: "DEVELOPER" } } })).toBe(0);
    expect(await db.projectMember.count()).toBe(0);
  });

  it("the schema output has no role field at all", () => {
    const parsed = registerSchema.parse({ ...valid, role: "ADMIN" });
    expect(parsed).not.toHaveProperty("role");
    expect(Object.keys(parsed).sort()).toEqual(["confirmPassword", "email", "name", "password"]);
  });
});

describe("registerAction: duplicate email", () => {
  it.each([
    ["the same email", "nia.new@example.test"],
    ["different casing and spaces", "  NIA.NEW@EXAMPLE.TEST "],
  ])("%s gives the neutral message and creates nothing", async (_label, email) => {
    await expect(registerAction(valid)).rejects.toThrow(SUCCESS);
    hashSpy.mockClear();

    const result = await registerAction({ ...valid, name: "Someone Else", email });
    expect(result).toEqual({ success: false, error: REGISTER_FAILED_MESSAGE });
    expect(await db.user.count()).toBe(1);
    // the duplicate path still pays for a bcrypt hash (no timing difference)
    expect(hashSpy).toHaveBeenCalledTimes(1);
  });

  it("an existing admin's email is not revealed either", async () => {
    const admin = await makeUser("ADMIN");
    const existing = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    const result = await registerAction({ ...valid, email: existing.email });
    expect(result).toEqual({ success: false, error: REGISTER_FAILED_MESSAGE });
    expect(REGISTER_FAILED_MESSAGE).not.toMatch(/exists|taken|registered|in use/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe("ADMIN");
  });
});

describe("registerAction: validation", () => {
  it.each([
    ["password shorter than 8", { password: "short7!", confirmPassword: "short7!" }, "password"],
    ["password longer than 72", { password: "x".repeat(73), confirmPassword: "x".repeat(73) }, "password"],
    ["passwords do not match", { confirmPassword: "a-different-one" }, "confirmPassword"],
    ["name shorter than 2", { name: " A " }, "name"],
    ["name longer than 80", { name: "N".repeat(81) }, "name"],
    ["invalid email", { email: "not-an-email" }, "email"],
  ])("%s -> field error, nothing created", async (_label, override, field) => {
    const result = await registerAction({ ...valid, ...override });
    expect(result.success).toBe(false);
    expect(result.fieldErrors?.[field]?.length).toBeGreaterThan(0);
    expect(await db.user.count()).toBe(0);
  });

  it("accepts exactly 8 and exactly 72 characters", async () => {
    expect(registerSchema.safeParse({ ...valid, password: "x".repeat(8), confirmPassword: "x".repeat(8) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...valid, password: "x".repeat(72), confirmPassword: "x".repeat(72) }).success).toBe(true);
  });

  it("garbage input never throws and creates nothing", async () => {
    for (const bad of [undefined, null, "string", 42, {}, []]) {
      const result = await registerAction(bad);
      expect(result.success).toBe(false);
    }
    expect(await db.user.count()).toBe(0);
  });
});

describe("registerAction: rate limit", () => {
  it(`allows ${MAX_REGISTRATIONS_PER_HOUR} attempts per IP per hour, then refuses with the generic message`, async () => {
    for (let i = 0; i < MAX_REGISTRATIONS_PER_HOUR; i++) {
      await expect(registerAction({ ...valid, email: `user${i}@example.test` })).rejects.toThrow(SUCCESS);
    }
    const result = await registerAction({ ...valid, email: "one-more@example.test" });
    expect(result).toEqual({ success: false, error: TOO_MANY_ATTEMPTS_MESSAGE });
    expect(await db.user.count()).toBe(MAX_REGISTRATIONS_PER_HOUR);
    expect(hashSpy).toHaveBeenCalledTimes(MAX_REGISTRATIONS_PER_HOUR); // refused before any work
  });

  it("failed attempts (e.g. duplicates) count too, so the limit cannot be used to probe emails", async () => {
    await expect(registerAction(valid)).rejects.toThrow(SUCCESS);
    for (let i = 1; i < MAX_REGISTRATIONS_PER_HOUR; i++) {
      expect(await registerAction(valid)).toEqual({ success: false, error: REGISTER_FAILED_MESSAGE });
    }
    expect(await registerAction(valid)).toEqual({ success: false, error: TOO_MANY_ATTEMPTS_MESSAGE });
  });

  it("another IP is not blocked", async () => {
    for (let i = 0; i < MAX_REGISTRATIONS_PER_HOUR; i++) {
      await expect(registerAction({ ...valid, email: `user${i}@example.test` })).rejects.toThrow(SUCCESS);
    }
    request.ip = "198.51.100.20";
    await expect(registerAction({ ...valid, email: "other-ip@example.test" })).rejects.toThrow(SUCCESS);
  });

  it("the window is one hour", () => {
    const start = 5_000_000;
    for (let i = 0; i < MAX_REGISTRATIONS_PER_HOUR; i++) registrationLimiter.record("ip-x", start + i);
    expect(registrationLimiter.isBlocked("ip-x", start + 60_000)).toBe(true);
    expect(registrationLimiter.isBlocked("ip-x", start + 60 * 60 * 1000 + MAX_REGISTRATIONS_PER_HOUR)).toBe(false);
  });
});

describe("kill switch: ALLOW_SELF_REGISTRATION", () => {
  it("is on when unset or 'true'", () => {
    expect(isSelfRegistrationEnabled()).toBe(true);
    process.env.ALLOW_SELF_REGISTRATION = "true";
    expect(isSelfRegistrationEnabled()).toBe(true);
  });

  it.each(["false", "FALSE", " false "])("'%s' turns it off: the action refuses and creates nothing", async (value) => {
    process.env.ALLOW_SELF_REGISTRATION = value;
    expect(isSelfRegistrationEnabled()).toBe(false);
    expect(await registerAction(valid)).toEqual({ success: false, error: REGISTRATION_CLOSED_MESSAGE });
    expect(await db.user.count()).toBe(0);
    expect(hashSpy).not.toHaveBeenCalled();
  });
});

describe("passwordHash is never returned", () => {
  it("registerDeveloper returns only safe fields", async () => {
    const user = await registerDeveloper(registerSchema.parse(valid));
    expect(user).not.toHaveProperty("passwordHash");
    expect(Object.keys(user).sort()).toEqual(["createdAt", "email", "id", "name", "role"]);
    expect(JSON.stringify(user)).not.toMatch(/\$2[aby]\$/);
  });

  it("the action's failure replies never contain a hash", async () => {
    await expect(registerAction(valid)).rejects.toThrow(SUCCESS);
    const result = await registerAction(valid);
    expect(JSON.stringify(result)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });
});
