import { NextResponse, type NextRequest } from "next/server";
import { auth, signOut } from "@/auth/auth";
import { db } from "@/lib/db";
import { LOGIN_PATH, ROLE_HOME } from "@/authorization/role-paths";

/**
 * GET /session-ended
 * requireUser() sends users here when their cookie no longer matches the
 * database (account deleted or role changed). We delete the cookie and go to
 * /login. Route handlers are allowed to change cookies; pages are not.
 *
 * Abuse limits (S4):
 * - It ONLY clears the cookie when the session is already stale (no user, or
 *   the role in the cookie differs from the database). A VALID session is left
 *   alone and sent to its own dashboard, so another site cannot log people out
 *   with <img src="/session-ended">.
 * - The redirect target is fixed (never taken from the query string), so it is
 *   not an open redirect, and nothing else is read from the request.
 * - The response is never cached.
 * Residual risk: a stale cookie can be cleared by such a link, but that user
 *   would be logged out on their next request anyway.
 *
 * signOut({ redirect: false }) only clears the cookie; we build the redirect
 * ourselves so the target is always on this site. Not linked anywhere (so it
 * is never prefetched).
 */
export async function GET(request: NextRequest) {
  const session = await auth();
  if (session?.user?.id) {
    const user = await db.user.findUnique({ where: { id: session.user.id }, select: { role: true } });
    if (user && user.role === session.user.role) {
      return noStore(NextResponse.redirect(new URL(ROLE_HOME[user.role], request.nextUrl)));
    }
  }

  await signOut({ redirect: false });
  return noStore(NextResponse.redirect(new URL(LOGIN_PATH, request.nextUrl)));
}

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  return response;
}
