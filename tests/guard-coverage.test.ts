import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Lint-style safety net: fails if someone adds a page or a server action
 * without calling a guard. Layouts do NOT re-run on client-side navigation,
 * so every page must check the user itself.
 */
const ROOT = path.resolve(__dirname, "..", "src");
const GUARD = /\brequire(Role|User)\s*\(/;

function filesUnder(dir: string, match: (file: string) => boolean): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return filesUnder(full, match);
    return match(entry) ? [full] : [];
  });
}

const rolePages = ["admin", "developer", "reviewer"].flatMap((area) =>
  filesUnder(path.join(ROOT, "app", area), (file) => file === "page.tsx" || file === "layout.tsx")
);

describe("guard coverage", () => {
  it("finds the role pages", () => {
    expect(rolePages.length).toBeGreaterThan(10);
  });

  it.each(rolePages.map((file) => [path.relative(ROOT, file)]))("%s calls requireRole/requireUser", (relative) => {
    const source = readFileSync(path.join(ROOT, relative), "utf8");
    // layouts delegate to RoleLayout, which calls requireRole
    const ok = GUARD.test(source) || (relative.endsWith("layout.tsx") && source.includes("<RoleLayout"));
    expect(ok, `${relative} must call requireRole() or requireUser()`).toBe(true);
  });

  const actionFiles = filesUnder(path.join(ROOT, "actions"), (file) => file.endsWith(".actions.ts"));

  it("every exported server action calls a guard (except login)", () => {
    const missing: string[] = [];
    for (const file of actionFiles) {
      const source = readFileSync(file, "utf8");
      const functions = source.split(/(?=export async function )/).filter((part) => part.startsWith("export async function "));
      for (const fn of functions) {
        const name = fn.match(/export async function (\w+)/)?.[1] ?? "?";
        // Public actions (explicit allowlist, nothing else may skip the guard):
        // - loginAction: nobody is logged in yet
        // - logoutAction: only clears the cookie
        // - registerAction: self-registration for logged-out visitors. It is protected
        //   instead by Zod, a per-IP rate limit, the ALLOW_SELF_REGISTRATION kill
        //   switch and a hard-coded DEVELOPER role (tests/registration.test.ts).
        if (name === "loginAction" || name === "logoutAction" || name === "registerAction") continue;
        if (!GUARD.test(fn)) missing.push(`${path.basename(file)}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
