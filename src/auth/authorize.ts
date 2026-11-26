import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { verifyPassword } from "@/auth/password";
import {
  clearLoginFailures,
  clientIpFromHeaders,
  isLoginBlocked,
  loginAttemptKey,
  recordLoginFailure,
} from "@/auth/login-rate-limit";
import { loginSchema } from "@/validations/auth.schema";

/**
 * A bcrypt hash (cost 12, same as real passwords) of a random value that was
 * thrown away. No account uses it and nobody knows a password for it. It is
 * only compared against when the email does not exist, so that "unknown
 * email" takes as long as "wrong password" (S1: no account discovery by timing).
 */
export const DUMMY_PASSWORD_HASH = "$2b$12$ZXbA3MySuyoVjJCRzAlt4.22whpG8TK7vexYcK4ZfnYbiVJxLYZ/a";

export type AuthorizedUser = { id: string; name: string; email: string; role: Role };

/**
 * The Credentials provider's authorize() (called from src/auth/auth.ts).
 * Kept in its own file so it can be unit tested without Auth.js.
 *
 * Every failure returns null (Auth.js turns that into one generic error):
 * invalid input, too many failed attempts, unknown email, wrong password,
 * or a role that is not the user's real role.
 */
export async function authorizeCredentials(
  credentials: Partial<Record<string, unknown>> | undefined,
  request: Request | undefined
): Promise<AuthorizedUser | null> {
  // 1. Validate the shape of the input
  const parsed = loginSchema.safeParse(credentials);
  if (!parsed.success) return null;
  const { email, password, role } = parsed.data;

  // 2. Rate limit (S2): refuse while this email + IP has too many recent failures.
  //    This runs for EVERY sign-in route (the login page's server action and a
  //    direct POST to /api/auth/callback/credentials).
  const key = loginAttemptKey(email, clientIpFromHeaders(request?.headers));
  if (isLoginBlocked(key)) return null;

  // 3. Find the user (passwordHash is read here only, never returned)
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, role: true, passwordHash: true },
  });

  // 4. ALWAYS run bcrypt, against a dummy hash when the email is unknown (S1)
  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);

  // 5. The selected role must match the REAL role in the database
  if (!user || !passwordOk || user.role !== role) {
    recordLoginFailure(key);
    return null;
  }

  // 6. Success: clear the counter. This object goes into the JWT via the jwt callback.
  clearLoginFailures(key);
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}
