import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth/auth.config";
import { getRedirectForPath } from "@/authorization/role-paths";

/**
 * Middleware runs on the Edge runtime BEFORE a page renders.
 *
 * It uses ONLY the edge-safe auth.config.ts (no Prisma, no bcrypt): it can read
 * and verify the JWT cookie, but it cannot look at the database. So its
 * redirects are "optimistic" — they make navigation smooth:
 *   - logged out on a role page        -> /login
 *   - wrong role for /admin|/developer|/reviewer -> own dashboard
 *   - logged in on /login (or /)       -> own dashboard
 *
 * It is NOT the security boundary. Every role layout calls requireRole(),
 * which re-checks the user in the database, and every server action is guarded.
 */
const { auth } = NextAuth(authConfig);

export default auth((request) => {
  const role = request.auth?.user?.role;
  const target = getRedirectForPath(request.nextUrl.pathname, role);

  if (target && target !== request.nextUrl.pathname) {
    return NextResponse.redirect(new URL(target, request.nextUrl));
  }
  return NextResponse.next();
});

export const config = {
  // Skip Auth.js API routes, Next internals and static files (anything with a file extension).
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)"],
};
