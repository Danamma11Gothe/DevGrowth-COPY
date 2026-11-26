import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import { ROLE_HOME } from "@/authorization/role-paths";
import { findNavItem, getNavItems } from "@/lib/navigation";

const labels = (role: Role) => getNavItems(role).map((i) => i.label);
const ROLES: Role[] = ["ADMIN", "DEVELOPER", "REVIEWER"];

describe("navigation config", () => {
  it("ADMIN sees exactly the admin items, in order", () => {
    expect(labels("ADMIN")).toEqual([
      "Dashboard",
      "Projects",
      "Developers",
      "Reviewers",
      "Pull Requests",
      "Review Feedback",
      "Recurring Issues",
      "Learning Resources",
      "Team Insights",
      "User Management",
      "Settings",
    ]);
  });

  it("DEVELOPER sees exactly the developer items, in order", () => {
    expect(labels("DEVELOPER")).toEqual([
      "Dashboard",
      "My Projects",
      "My Pull Requests",
      "My Review Feedback",
      "Recurring Issues",
      "Learning Resources",
      "My Progress",
      "Profile",
    ]);
  });

  it("REVIEWER sees exactly the reviewer items, in order", () => {
    expect(labels("REVIEWER")).toEqual([
      "Dashboard",
      "Assigned Projects",
      "Pull Requests",
      "Review Feedback",
      "Recurring Issues",
      "Team Insights",
      "Profile",
    ]);
  });

  it("admin-only items are never shown to other roles", () => {
    for (const role of ["DEVELOPER", "REVIEWER"] as const) {
      expect(labels(role)).not.toContain("User Management");
      expect(labels(role)).not.toContain("Settings");
      expect(labels(role)).not.toContain("Developers");
    }
    expect(labels("DEVELOPER")).not.toContain("Team Insights");
  });

  it.each(ROLES)("%s: the first item is the dashboard at ROLE_HOME", (role) => {
    expect(getNavItems(role)[0]).toMatchObject({ label: "Dashboard", href: ROLE_HOME[role] });
  });

  it.each(ROLES)("%s: every link stays inside the role's own area and is unique", (role) => {
    const hrefs = getNavItems(role).map((i) => i.href);
    const prefix = `/${role.toLowerCase()}/`;
    for (const href of hrefs) {
      expect(href.startsWith(prefix), href).toBe(true);
      // exactly one segment after the role, so it matches the [section] route
      expect(href.slice(prefix.length), href).toMatch(/^[a-z-]+$/);
    }
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it.each(ROLES)("%s: every nav item has a real page (no placeholders left)", (role) => {
    const missing = getNavItems(role)
      .map((i) => i.href)
      .filter((href) => !existsSync(path.resolve(__dirname, "..", "src", "app", `.${href}`, "page.tsx")));
    expect(missing).toEqual([]);
  });

  it("findNavItem only finds items in the given role's list", () => {
    expect(findNavItem("ADMIN", "/admin/users")?.label).toBe("User Management");
    expect(findNavItem("DEVELOPER", "/admin/users")).toBeUndefined();
    expect(findNavItem("DEVELOPER", "/developer/users")).toBeUndefined();
    expect(findNavItem("REVIEWER", "/reviewer/not-a-page")).toBeUndefined();
  });
});
