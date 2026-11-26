import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock only Auth.js's signIn/signOut and Next's redirect().
const authMock = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/auth/auth", () => authMock);
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
// The request headers (the client IP is part of the rate-limit key).
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));

import { loginAction, logoutAction } from "@/actions/auth.actions";
import { LOGIN_FAILED_MESSAGE } from "@/validations/auth.schema";
import {
  loginAttemptKey,
  MAX_FAILED_ATTEMPTS,
  recordLoginFailure,
  resetLoginRateLimit,
  TOO_MANY_ATTEMPTS_MESSAGE,
} from "@/auth/login-rate-limit";

class CredentialsSignin extends Error {
  name = "CredentialsSignin";
}

const valid = { email: "  Dana@Example.com ", password: "secret-pass", role: "DEVELOPER" };

beforeEach(() => {
  authMock.signIn.mockReset();
  authMock.signOut.mockReset();
  resetLoginRateLimit();
});

describe("loginAction", () => {
  it("on success redirects to the role's home, never to a client-supplied URL", async () => {
    authMock.signIn.mockResolvedValue(undefined);
    await expect(
      loginAction({ ...valid, redirectTo: "https://evil.example", callbackUrl: "/admin/dashboard" })
    ).rejects.toThrow("NEXT_REDIRECT:/developer/dashboard");

    expect(authMock.signIn).toHaveBeenCalledWith("credentials", {
      email: "dana@example.com",
      password: "secret-pass",
      role: "DEVELOPER",
      redirect: false,
    });
  });

  it("wrong email, password or role all give the same generic message", async () => {
    authMock.signIn.mockRejectedValue(new CredentialsSignin());
    expect(await loginAction(valid)).toEqual({ success: false, error: LOGIN_FAILED_MESSAGE });
  });

  it("unexpected sign-in errors also give the generic message", async () => {
    authMock.signIn.mockRejectedValue(new Error("database is down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loginAction(valid)).toEqual({ success: false, error: LOGIN_FAILED_MESSAGE });
  });

  it("invalid input never reaches signIn and gives the generic message", async () => {
    for (const bad of [{}, { ...valid, email: "nope" }, { ...valid, role: "SUPERUSER" }, { ...valid, password: "" }]) {
      expect(await loginAction(bad)).toEqual({ success: false, error: LOGIN_FAILED_MESSAGE });
    }
    expect(authMock.signIn).not.toHaveBeenCalled();
  });

  it("when the email + IP is rate limited, refuses with the generic 'too many' message and never calls signIn", async () => {
    const key = loginAttemptKey("dana@example.com", "203.0.113.7");
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) recordLoginFailure(key);

    expect(await loginAction(valid)).toEqual({ success: false, error: TOO_MANY_ATTEMPTS_MESSAGE });
    expect(authMock.signIn).not.toHaveBeenCalled();
    // the message must not hint at the account
    expect(TOO_MANY_ATTEMPTS_MESSAGE).not.toMatch(/dana|exist|account|password|role/i);
  });

  it("a different IP for the same email is not blocked", async () => {
    const otherIp = loginAttemptKey("dana@example.com", "198.51.100.1");
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) recordLoginFailure(otherIp);
    authMock.signIn.mockRejectedValue(new CredentialsSignin());
    expect(await loginAction(valid)).toEqual({ success: false, error: LOGIN_FAILED_MESSAGE });
    expect(authMock.signIn).toHaveBeenCalledTimes(1);
  });
});

describe("logoutAction", () => {
  it("clears the session and redirects to /login", async () => {
    await expect(logoutAction()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(authMock.signOut).toHaveBeenCalledWith({ redirect: false });
  });
});
