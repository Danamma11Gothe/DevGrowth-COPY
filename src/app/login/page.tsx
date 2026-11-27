import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth/auth";
import { REGISTER_PATH, ROLE_HOME } from "@/authorization/role-paths";
import { isSelfRegistrationEnabled } from "@/services/registration.service";
import { Alert } from "@/components/ui/alert";
import { AuthSplitLayout } from "@/components/layout/auth-split-layout";
import { LoginForm } from "@/components/features/auth/login-form";
import { authLinkClass } from "@/components/features/auth/auth-link";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * /login — public page (Server Component).
 * Already logged in? Go to your dashboard (the middleware usually does this
 * first; this is a second check). The form itself is a Client Component.
 *
 * ?registered=1 (and ONLY that exact value) shows "Account created". Nothing
 * else is read from the URL: no email is ever prefilled from it.
 */
export default async function LoginPage({ searchParams }: Props) {
  const session = await auth();
  if (session?.user?.role) {
    redirect(ROLE_HOME[session.user.role]);
  }
  const justRegistered = (await searchParams).registered === "1";

  return (
    <AuthSplitLayout>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight text-zinc-900">Sign in</h1>
      {justRegistered ? (
        <Alert variant="success" className="mb-6">
          Account created. You can sign in now.
        </Alert>
      ) : null}
      <LoginForm />
      {isSelfRegistrationEnabled() ? (
        <p className="mt-6 text-center text-sm text-zinc-600">
          Don&apos;t have an account?{" "}
          <Link href={REGISTER_PATH} className={authLinkClass}>
            Create account
          </Link>
        </p>
      ) : null}
    </AuthSplitLayout>
  );
}
