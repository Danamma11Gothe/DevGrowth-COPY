import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";

export const metadata: Metadata = { title: "Page not found" };

/**
 * Shown for URLs that match no route at all (for example /admin/unknown).
 * Records that exist but are hidden use the role areas' own not-found page.
 * Static: it shows no user data. "/" sends you to your dashboard or to /login.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="flex max-w-sm flex-col items-center text-center">
        <div className="mb-3 rounded-full bg-zinc-100 p-3">
          <SearchX aria-hidden className="size-6 text-zinc-500" />
        </div>
        <h1 className="text-lg font-semibold text-zinc-900">Page not found</h1>
        <p className="mt-1 text-sm text-zinc-600">This page does not exist, or you do not have access to it.</p>
        <Link
          href="/"
          className="mt-4 rounded-md text-sm font-medium text-indigo-600 hover:text-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          Back to your dashboard
        </Link>
      </div>
    </main>
  );
}
