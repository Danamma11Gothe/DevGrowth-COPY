import type { Role } from "@prisma/client";

/**
 * Role -> URL rules.
 *
 * EDGE-SAFE: this file is imported by middleware.ts, which runs on the Edge
 * runtime. It must never import Prisma, bcrypt or the database
 * (`import type` is fine: it disappears when compiled).
 */

export const LOGIN_PATH = "/login";

/** Public self-registration page (new accounts are always Developers). */
export const REGISTER_PATH = "/register";

/** Where a successful registration goes: the login page with a success message. */
export const REGISTERED_LOGIN_PATH = "/login?registered=1";

/** Clears a stale session cookie, then sends the user to /login. */
export const SESSION_ENDED_PATH = "/session-ended";

/** Where each role lands after login. */
export const ROLE_HOME: Record<Role, string> = {
  ADMIN: "/admin/dashboard",
  DEVELOPER: "/developer/dashboard",
  REVIEWER: "/reviewer/dashboard",
};

/** The first URL segment that belongs to each role ("/admin/..." etc.). */
export const ROLE_SEGMENT: Record<Role, string> = {
  ADMIN: "admin",
  DEVELOPER: "developer",
  REVIEWER: "reviewer",
};

const SEGMENT_OWNER: Record<string, Role> = {
  admin: "ADMIN",
  developer: "DEVELOPER",
  reviewer: "REVIEWER",
};

/**
 * Middleware decision as a pure function (easy to test).
 * Returns the path to redirect to, or null to let the request through.
 *
 * These are OPTIMISTIC redirects for a smooth experience only. The real
 * security check is requireRole() in each role layout and in every action.
 */
export function getRedirectForPath(pathname: string, role: Role | undefined): string | null {
  // Public pages for logged-out visitors; a logged-in user goes to their dashboard.
  if (pathname === LOGIN_PATH || pathname === REGISTER_PATH) {
    return role ? ROLE_HOME[role] : null;
  }
  if (pathname === "/") {
    return role ? ROLE_HOME[role] : LOGIN_PATH;
  }

  const owner = SEGMENT_OWNER[pathname.split("/")[1] ?? ""];
  if (!owner) return null; // not a role area (e.g. /session-ended)
  if (!role) return LOGIN_PATH;
  if (owner !== role) return ROLE_HOME[role];
  return null;
}
