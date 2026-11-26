import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TrendingUp } from "lucide-react";
import { auth } from "@/auth/auth";
import { ROLE_HOME } from "@/authorization/role-paths";
import { LoginForm } from "@/components/features/auth/login-form";

export const metadata: Metadata = { title: "Log in" };

/**
 * /login — public page (Server Component).
 * Already logged in? Go to your dashboard (the middleware usually does this
 * first; this is a second check). The form itself is a Client Component.
 */
export default async function LoginPage() {
  const session = await auth();
  if (session?.user?.role) {
    redirect(ROLE_HOME[session.user.role]);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <TrendingUp aria-hidden className="size-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">DevGrowth</h1>
          <p className="mt-1 text-sm text-zinc-500">Code Review Learning &amp; Developer Improvement Platform</p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
