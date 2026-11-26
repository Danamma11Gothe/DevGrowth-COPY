import Link from "next/link";
import { Users } from "lucide-react";
import type { DeveloperOverview } from "@/services/developer.service";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function DevelopersTable({
  developers,
  basePath,
  showEmail,
}: {
  developers: DeveloperOverview[];
  basePath: string;
  showEmail: boolean;
}) {
  if (developers.length === 0) {
    return <EmptyState icon={Users} title="No developers yet" description="Developers you can see will appear here." />;
  }
  return (
    <Table>
      <TableCaption>Developers</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="text-right">Pull requests</TableHead>
          <TableHead className="text-right">Review comments</TableHead>
          <TableHead>Recurring categories</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {developers.map((d) => (
          <TableRow key={d.id}>
            <TableCell>
              <Link
                href={`${basePath}/developers/${d.id}`}
                className="rounded-sm font-medium text-zinc-900 hover:text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {d.name}
              </Link>
              {showEmail ? <span className="block text-xs text-zinc-500">{d.email}</span> : null}
            </TableCell>
            <TableCell className="text-right tabular-nums">{d.pullRequestCount}</TableCell>
            <TableCell className="text-right tabular-nums">{d.reviewCommentCount}</TableCell>
            <TableCell>
              {d.recurringCategories.length ? (
                <div className="flex flex-wrap gap-1">
                  {d.recurringCategories.map((c) => (
                    <Badge key={c.categoryId} variant="warning" title={`${c.distinctPullRequestCount} different pull requests`}>
                      {c.categoryName} · {c.distinctPullRequestCount} PRs
                    </Badge>
                  ))}
                </div>
              ) : (
                <span className="text-zinc-400">None</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
