import Link from "next/link";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/components/ui/card";

export type Stat = { label: string; value: number; href?: string };

/**
 * Row of number tiles: a number and a short label, nothing else.
 * Every value comes from the database via a service.
 * Valid list markup for screen readers: each tile is a <div> placed directly
 * in the <dl>, holding only its <dt> (label) and <dd> (value).
 */
export function StatGrid({ stats }: { stats: Stat[] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {stats.map((stat) => (
        <div key={stat.label} className={cn(cardSurface, "flex flex-col-reverse px-5 py-4")}>
          <dt className="mt-1 text-sm text-zinc-600">{stat.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums text-zinc-900">
            {stat.href ? (
              <Link
                href={stat.href}
                aria-label={`${stat.value} ${stat.label}`}
                className="rounded-sm hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {stat.value}
              </Link>
            ) : (
              stat.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
