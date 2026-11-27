import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth/auth";
import { LOGIN_PATH, ROLE_HOME } from "@/authorization/role-paths";
import { isSelfRegistrationEnabled } from "@/services/registration.service";
import { AuthSplitLayout } from "@/components/layout/auth-split-layout";
import { RegisterForm } from "@/components/features/auth/register-form";
import { authLinkClass } from "@/components/features/auth/auth-link";

export const metadata: Metadata = { title: "Create account" };

/**
 * /register — public page (Server Component).
 * - ALLOW_SELF_REGISTRATION="false" -> 404 (the action refuses too).
 * - Already logged in -> your own dashboard (the middleware does this first).
 * There is no role choice: every new account is a Developer.
 */
export default async function RegisterPage() {
  if (!isSelfRegistrationEnabled()) notFound();
  const session = await auth();
  if (session?.user?.role) {
    redirect(ROLE_HOME[session.user.role]);
  }

  return (
    <AuthSplitLayout>
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Create account</h1>
      <p className="mb-6 mt-1 text-sm text-zinc-600">New accounts start as Developer.</p>
      <RegisterForm />
      <p className="mt-6 text-center text-sm text-zinc-600">
        Already have an account?{" "}
        <Link href={LOGIN_PATH} className={authLinkClass}>
          Sign in
        </Link>
      </p>
    </AuthSplitLayout>
  );
}
