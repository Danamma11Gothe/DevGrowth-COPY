import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";

export type Stat = { label: string; value: number; href?: string; hint?: string };

/** Row of number tiles. Every value comes from the database via a service. */
export function StatGrid({ stats }: { stats: Stat[] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {stats.map((stat) => (
        <Card key={stat.label}>
          <CardContent>
            <dt className="text-sm text-zinc-500">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">
              {stat.href ? (
                <Link
                  href={stat.href}
                  className="rounded-sm hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {stat.value}
                </Link>
              ) : (
                stat.value
              )}
            </dd>
            {stat.hint ? <p className="mt-1 text-xs text-zinc-500">{stat.hint}</p> : null}
          </CardContent>
        </Card>
      ))}
    </dl>
  );
}
