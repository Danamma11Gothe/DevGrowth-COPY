import Link from "next/link";
import { SearchX } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

/** Shown instantly while a page in a role area is loading (loading.tsx). */
export function RouteLoading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <Card>
        <CardContent className="space-y-3 py-5">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Shown when a page calls notFound(): unknown ids AND records the user may not
 * see look exactly the same, so nothing is revealed.
 */
export function RouteNotFound() {
  return (
    <EmptyState
      icon={SearchX}
      headingLevel={1}
      title="Page not found"
      description="This page does not exist, or you do not have access to it."
      action={
        <Link href="/" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
          Back to your dashboard
        </Link>
      }
    />
  );
}
