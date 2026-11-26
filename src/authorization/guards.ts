import { cache } from "react";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { auth } from "@/auth/auth";
import { db } from "@/lib/db";
import { hasRole, ROLE_HOME } from "@/authorization/roles";
import { LOGIN_PATH, SESSION_ENDED_PATH } from "@/authorization/role-paths";

/** The logged-in user as currently stored in the database (never passwordHash). */
export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

/**
 * Loads the user behind the session cookie FROM THE DATABASE on every call.
 * The JWT cookie can be up to 8 hours old, so we never trust its role alone:
 * - no session                       -> /login
 * - user deleted, or role changed    -> /session-ended (clears the stale cookie,
 *                                       then goes to /login; redirecting straight
 *                                       to /login would loop with the middleware)
 *
 * `cache` (React) runs the query once per request even if several components call it.
 */
export const requireUser = cache(async (): Promise<CurrentUser> => {
  const session = await auth();
  if (!session?.user?.id) {
    redirect(LOGIN_PATH);
  }

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, role: true },
  });

  if (!user || user.role !== session.user.role) {
    redirect(SESSION_ENDED_PATH);
  }

  return user;
});

/** requireUser + role check. A wrong role is sent to its own home page. */
export async function requireRole(allowed: Role[]): Promise<CurrentUser> {
  const user = await requireUser();

  if (!hasRole(user.role, allowed)) {
    redirect(ROLE_HOME[user.role]);
  }

  return user;
}
