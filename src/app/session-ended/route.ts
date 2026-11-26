import { signOut } from "@/auth/auth";
import { LOGIN_PATH } from "@/authorization/role-paths";

/**
 * GET /session-ended
 * requireUser() sends users here when their cookie no longer matches the
 * database (account deleted or role changed). We delete the cookie and go to
 * /login. Route handlers are allowed to change cookies; pages are not.
 *
 * Not linked anywhere (so it is never prefetched).
 */
export async function GET() {
  await signOut({ redirectTo: LOGIN_PATH });
}
