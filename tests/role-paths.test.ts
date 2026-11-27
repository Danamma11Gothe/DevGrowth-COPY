import { describe, expect, it } from "vitest";
import { getRedirectForPath, ROLE_HOME } from "@/authorization/role-paths";

describe("ROLE_HOME", () => {
  it("points every role at its dashboard", () => {
    expect(ROLE_HOME).toEqual({
      ADMIN: "/admin/dashboard",
      DEVELOPER: "/developer/dashboard",
      REVIEWER: "/reviewer/dashboard",
    });
  });
});

describe("middleware redirects (getRedirectForPath)", () => {
  it("logged-out users are sent to /login from any role area", () => {
    for (const path of ["/admin/dashboard", "/developer/projects", "/reviewer", "/"]) {
      expect(getRedirectForPath(path, undefined), path).toBe("/login");
    }
  });

  it("logged-out users can open /login and /session-ended", () => {
    expect(getRedirectForPath("/login", undefined)).toBeNull();
    expect(getRedirectForPath("/session-ended", undefined)).toBeNull();
  });

  it("logged-in users on /login or / go to their own home", () => {
    expect(getRedirectForPath("/login", "REVIEWER")).toBe("/reviewer/dashboard");
    expect(getRedirectForPath("/", "ADMIN")).toBe("/admin/dashboard");
  });

  it("logged-out users can open /register", () => {
    expect(getRedirectForPath("/register", undefined)).toBeNull();
  });

  it("logged-in users on /register go to their own home (every role)", () => {
    expect(getRedirectForPath("/register", "ADMIN")).toBe("/admin/dashboard");
    expect(getRedirectForPath("/register", "DEVELOPER")).toBe("/developer/dashboard");
    expect(getRedirectForPath("/register", "REVIEWER")).toBe("/reviewer/dashboard");
  });

  it("look-alikes of /register are not treated as the register page", () => {
    expect(getRedirectForPath("/registers", "ADMIN")).toBeNull();
    expect(getRedirectForPath("/register/extra", "ADMIN")).toBeNull();
  });

  it("a user typing another role's URL is sent to their own home", () => {
    expect(getRedirectForPath("/admin/users", "DEVELOPER")).toBe("/developer/dashboard");
    expect(getRedirectForPath("/developer/profile", "REVIEWER")).toBe("/reviewer/dashboard");
    expect(getRedirectForPath("/reviewer/dashboard", "ADMIN")).toBe("/admin/dashboard");
  });

  it("a user inside their own area is let through", () => {
    expect(getRedirectForPath("/developer/pull-requests", "DEVELOPER")).toBeNull();
    expect(getRedirectForPath("/admin", "ADMIN")).toBeNull();
  });

  it("does not treat look-alike segments as role areas", () => {
    expect(getRedirectForPath("/administrator", undefined)).toBeNull();
  });
});
