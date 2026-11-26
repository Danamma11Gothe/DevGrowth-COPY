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

import { loginAction, logoutAction } from "@/actions/auth.actions";
import { LOGIN_FAILED_MESSAGE } from "@/validations/auth.schema";

class CredentialsSignin extends Error {
  name = "CredentialsSignin";
}

const valid = { email: "  Dana@Example.com ", password: "secret-pass", role: "DEVELOPER" };

beforeEach(() => {
  authMock.signIn.mockReset();
  authMock.signOut.mockReset();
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
});

describe("logoutAction", () => {
  it("clears the session and redirects to /login", async () => {
    await expect(logoutAction()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(authMock.signOut).toHaveBeenCalledWith({ redirect: false });
  });
});
