import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";
import { NextRequest } from "next/server";

// Mock only Auth.js (session reader + signOut). The database lookup is real (test.db).
const authMock = vi.hoisted(() => ({
  session: null as null | { user: { id: string; role: Role } },
  signOut: vi.fn(),
}));
vi.mock("@/auth/auth", () => ({
  auth: async () => authMock.session,
  signOut: authMock.signOut,
}));

import { GET } from "@/app/session-ended/route";
import { db } from "@/lib/db";
import { makeUser, resetDb } from "./helpers/db";

const call = (url = "http://localhost:3000/session-ended") => GET(new NextRequest(url));

beforeEach(async () => {
  await resetDb();
  authMock.session = null;
  authMock.signOut.mockReset();
});

describe("GET /session-ended (S4)", () => {
  it("a VALID session is not logged out: it is sent to its own dashboard", async () => {
    const dev = await makeUser("DEVELOPER");
    authMock.session = { user: { id: dev.id, role: "DEVELOPER" } };
    const res = await call();
    expect(authMock.signOut).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe("http://localhost:3000/developer/dashboard");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("a deleted user's cookie is cleared, then /login", async () => {
    const dev = await makeUser("DEVELOPER");
    authMock.session = { user: { id: dev.id, role: "DEVELOPER" } };
    await db.user.delete({ where: { id: dev.id } });
    const res = await call();
    expect(authMock.signOut).toHaveBeenCalledWith({ redirect: false });
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("a cookie with an outdated role is cleared, then /login", async () => {
    const user = await makeUser("REVIEWER");
    authMock.session = { user: { id: user.id, role: "DEVELOPER" } };
    const res = await call();
    expect(authMock.signOut).toHaveBeenCalledTimes(1);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("ignores any redirect target in the query string (no open redirect)", async () => {
    const res = await call("http://localhost:3000/session-ended?callbackUrl=https://evil.example&redirectTo=//evil.example");
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });
});
