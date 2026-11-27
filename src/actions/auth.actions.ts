"use server";

import { z } from "zod";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth/auth";
import {
  clientIpFromHeaders,
  isLoginBlocked,
  loginAttemptKey,
  registrationLimiter,
  TOO_MANY_ATTEMPTS_MESSAGE,
} from "@/auth/login-rate-limit";
import { LOGIN_PATH, REGISTERED_LOGIN_PATH, ROLE_HOME } from "@/authorization/role-paths";
import { isSelfRegistrationEnabled, registerDeveloper } from "@/services/registration.service";
import {
  LOGIN_FAILED_MESSAGE,
  loginSchema,
  REGISTER_FAILED_MESSAGE,
  registerSchema,
  REGISTRATION_CLOSED_MESSAGE,
} from "@/validations/auth.schema";

export type LoginFailure = { success: false; error: string };
export type RegisterFailure = { success: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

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
 * Every failure returns the same generic message. The one exception is the
 * rate limit (5 failed attempts per email + IP in 15 minutes): the reply is then
 * "Too many attempts. Try again later." for that email, whether or not the
 * account exists. authorize() enforces the limit too; this only picks the text.
 */
export async function loginAction(input: unknown): Promise<LoginFailure> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: LOGIN_FAILED_MESSAGE };
  }

  const attemptKey = loginAttemptKey(parsed.data.email, clientIpFromHeaders(await headers()));
  if (isLoginBlocked(attemptKey)) {
    return { success: false, error: TOO_MANY_ATTEMPTS_MESSAGE };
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

/**
 * Self-registration (PUBLIC, like loginAction: nobody is logged in yet).
 *   1. Kill switch: refused when ALLOW_SELF_REGISTRATION="false".
 *   2. Zod validates on the server. Any "role" in the request is dropped.
 *   3. Rate limit: at most 5 account-creation attempts per IP per hour.
 *   4. registerDeveloper() hashes the password and creates a DEVELOPER with no projects.
 *   5. Success -> /login?registered=1. The user is NOT signed in automatically.
 * Any create failure (e.g. the email is taken) gives one neutral message.
 */
export async function registerAction(input: unknown): Promise<RegisterFailure> {
  if (!isSelfRegistrationEnabled()) {
    return { success: false, error: REGISTRATION_CLOSED_MESSAGE };
  }

  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const ipKey = clientIpFromHeaders(await headers());
  if (registrationLimiter.isBlocked(ipKey)) {
    return { success: false, error: TOO_MANY_ATTEMPTS_MESSAGE };
  }
  registrationLimiter.record(ipKey);

  try {
    await registerDeveloper(parsed.data);
  } catch (error) {
    // Expected (email taken) and unexpected errors look the same to the visitor.
    // Only the error's name is logged — never the email or password.
    if (!(error instanceof Error && error.name === "AppError")) {
      console.error(`[register] ${error instanceof Error ? error.name : "unknown error"}`);
    }
    return { success: false, error: REGISTER_FAILED_MESSAGE };
  }

  redirect(REGISTERED_LOGIN_PATH);
}

/** Deletes the session cookie and goes back to the login page. */
export async function logoutAction(): Promise<void> {
  await signOut({ redirect: false });
  redirect(LOGIN_PATH);
}
