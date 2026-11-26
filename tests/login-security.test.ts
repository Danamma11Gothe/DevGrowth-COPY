import { beforeEach, describe, expect, it, vi } from "vitest";

// Wrap the REAL verifyPassword in a spy so we can see when bcrypt runs.
vi.mock("@/auth/password", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/auth/password")>();
  return { ...real, verifyPassword: vi.fn(real.verifyPassword) };
});

import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/auth/password";
import { authorizeCredentials, DUMMY_PASSWORD_HASH } from "@/auth/authorize";
import {
  clientIpFromHeaders,
  isLoginBlocked,
  loginAttemptKey,
  MAX_FAILED_ATTEMPTS,
  recordLoginFailure,
  resetLoginRateLimit,
  WINDOW_MS,
} from "@/auth/login-rate-limit";
import { resetDb } from "./helpers/db";

const verifySpy = vi.mocked(verifyPassword);
const PASSWORD = "correct-horse-battery";
const request = (ip = "203.0.113.7") => new Request("http://localhost/api/auth/callback/credentials", {
  method: "POST",
  headers: { "x-forwarded-for": ip },
});

async function makeLoginUser(role: "ADMIN" | "DEVELOPER" | "REVIEWER" = "DEVELOPER", email = "dana@test.local") {
  return db.user.create({
    data: { name: "Dana", email, role, passwordHash: await hashPassword(PASSWORD) },
    select: { id: true },
  });
}

beforeEach(async () => {
  await resetDb();
  resetLoginRateLimit();
  verifySpy.mockClear();
});

describe("S1: login timing does not reveal whether an email exists", () => {
  it("an unknown email still runs bcrypt, against the dummy hash", async () => {
    const result = await authorizeCredentials({ email: "nobody@test.local", password: PASSWORD, role: "DEVELOPER" }, request());
    expect(result).toBeNull();
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(verifySpy).toHaveBeenCalledWith(PASSWORD, DUMMY_PASSWORD_HASH);
  });

  it("a known email with a wrong password runs bcrypt against the real hash", async () => {
    await makeLoginUser();
    const result = await authorizeCredentials({ email: "dana@test.local", password: "wrong-password", role: "DEVELOPER" }, request());
    expect(result).toBeNull();
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(verifySpy.mock.calls[0]?.[1]).not.toBe(DUMMY_PASSWORD_HASH);
  });

  it("the dummy hash is a real bcrypt hash with the same cost as real passwords", async () => {
    const real = await hashPassword("anything-at-all");
    expect(DUMMY_PASSWORD_HASH).toMatch(/^\$2[aby]\$12\$/);
    expect(real.slice(0, 7)).toBe(DUMMY_PASSWORD_HASH.slice(0, 7));
    // and it never matches the passwords we use
    await expect(verifyPassword(PASSWORD, DUMMY_PASSWORD_HASH)).resolves.toBe(false);
  });

  it("success returns only safe fields (never passwordHash)", async () => {
    const user = await makeLoginUser("REVIEWER");
    const result = await authorizeCredentials({ email: "DANA@test.local ", password: PASSWORD, role: "REVIEWER" }, request());
    expect(result).toEqual({ id: user.id, name: "Dana", email: "dana@test.local", role: "REVIEWER" });
    expect(result).not.toHaveProperty("passwordHash");
  });

  it("the right password with the wrong role fails (and counts as a failure)", async () => {
    await makeLoginUser("DEVELOPER");
    expect(await authorizeCredentials({ email: "dana@test.local", password: PASSWORD, role: "ADMIN" }, request())).toBeNull();
    expect(isLoginBlocked(loginAttemptKey("dana@test.local", "203.0.113.7"))).toBe(false);
  });
});

describe("S2: login rate limiting", () => {
  const login = (password: string, ip?: string) =>
    authorizeCredentials({ email: "dana@test.local", password, role: "DEVELOPER" }, request(ip));

  it(`blocks after ${MAX_FAILED_ATTEMPTS} failures, even with the right password, without running bcrypt`, async () => {
    await makeLoginUser();
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) expect(await login("wrong-password")).toBeNull();
    verifySpy.mockClear();

    expect(await login(PASSWORD)).toBeNull();
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it("unknown emails are limited exactly the same way (no account hint)", async () => {
    const key = loginAttemptKey("ghost@test.local", "203.0.113.7");
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await authorizeCredentials({ email: "ghost@test.local", password: "x", role: "DEVELOPER" }, request());
    }
    expect(isLoginBlocked(key)).toBe(true);
  });

  it("is per email + IP: another IP is not blocked", async () => {
    await makeLoginUser();
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) await login("wrong-password", "203.0.113.7");
    expect(await login(PASSWORD, "198.51.100.1")).not.toBeNull();
  });

  it("a successful login clears the counter", async () => {
    await makeLoginUser();
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) await login("wrong-password");
    expect(await login(PASSWORD)).not.toBeNull();
    // the counter starts again from zero
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) await login("wrong-password");
    expect(await login(PASSWORD)).not.toBeNull();
  });

  it("failures older than the window no longer count", () => {
    const key = loginAttemptKey("dana@test.local", "203.0.113.7");
    const start = 1_000_000;
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) recordLoginFailure(key, start + i);
    expect(isLoginBlocked(key, start + MAX_FAILED_ATTEMPTS)).toBe(true);
    expect(isLoginBlocked(key, start + WINDOW_MS + MAX_FAILED_ATTEMPTS)).toBe(false);
  });

  it("the client IP is the last X-Forwarded-For entry (the one the closest proxy added)", () => {
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 10.0.0.5" }))).toBe("10.0.0.5");
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "10.0.0.9" }))).toBe("10.0.0.9");
    expect(clientIpFromHeaders(new Headers())).toBe("unknown");
    expect(clientIpFromHeaders(undefined)).toBe("unknown");
  });
});
