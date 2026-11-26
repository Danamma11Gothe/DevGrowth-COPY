import { NextResponse, type NextRequest } from "next/server";
import { signOut } from "@/auth/auth";
import { LOGIN_PATH } from "@/authorization/role-paths";

/**
 * GET /session-ended
 * requireUser() sends users here when their cookie no longer matches the
 * database (account deleted or role changed). We delete the cookie and go to
 * /login. Route handlers are allowed to change cookies; pages are not.
 *
 * signOut({ redirect: false }) only clears the cookie; we build the redirect
 * ourselves so the target is always exactly /login on this site.
 * Not linked anywhere (so it is never prefetched).
 */
export async function GET(request: NextRequest) {
  await signOut({ redirect: false });
  return NextResponse.redirect(new URL(LOGIN_PATH, request.nextUrl));
}
