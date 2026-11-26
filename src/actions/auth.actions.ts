"use server";

import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth/auth";
import { LOGIN_PATH, ROLE_HOME } from "@/authorization/role-paths";
import { LOGIN_FAILED_MESSAGE, loginSchema } from "@/validations/auth.schema";

export type LoginFailure = { success: false; error: string };

/**
 * Login flow:
 *   1. Zod validates { email, password, role } on the server.
 *   2. signIn("credentials", { redirect: false }) runs authorize() in
 *      src/auth/auth.ts: finds the user, checks the bcrypt hash, and REQUIRES the
 *      chosen role to equal the role stored in the database. On success Auth.js
 *      sets the JWT session cookie.
 *   3. We redirect to ROLE_HOME for that role. The client never sends a
 *      redirect URL. (authorize() only succeeds when the role matches the
 *      database, so it is the same role that is now in the session.)
 *
 * Every failure returns the same generic message.
 */
export async function loginAction(input: unknown): Promise<LoginFailure> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: LOGIN_FAILED_MESSAGE };
  }

  try {
    await signIn("credentials", { ...parsed.data, redirect: false });
  } catch (error) {
    // CredentialsSignin (bad email/password/role) and any other auth error.
    // Only the error's name is logged — never the email or password.
    if (!(error instanceof Error && error.name === "CredentialsSignin")) {
      console.error(`[login] ${error instanceof Error ? error.name : "unknown error"}`);
    }
    return { success: false, error: LOGIN_FAILED_MESSAGE };
  }

  redirect(ROLE_HOME[parsed.data.role]);
}

/** Deletes the session cookie and goes back to the login page. */
export async function logoutAction(): Promise<void> {
  await signOut({ redirect: false });
  redirect(LOGIN_PATH);
}
