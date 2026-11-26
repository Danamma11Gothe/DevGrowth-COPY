import Link from "next/link";
import { GitPullRequest } from "lucide-react";
import type { PullRequestSummary } from "@/services/pull-request.service";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, humanize, PR_STATUS_BADGE } from "@/lib/format";

/** Pull request list shared by every role (columns can be hidden). */
export function PullRequestsTable({
  pullRequests,
  basePath,
  showProject = true,
  showDeveloper = true,
  emptyTitle = "No pull requests yet",
  emptyText,
}: {
  pullRequests: PullRequestSummary[];
  basePath: string;
  showProject?: boolean;
  showDeveloper?: boolean;
  emptyTitle?: string;
  emptyText?: string;
}) {
  if (pullRequests.length === 0) {
    return <EmptyState icon={GitPullRequest} title={emptyTitle} description={emptyText} />;
  }
  return (
    <Table>
      <TableCaption>Pull requests</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Title</TableHead>
          {showProject ? <TableHead>Project</TableHead> : null}
          {showDeveloper ? <TableHead>Developer</TableHead> : null}
          <TableHead className="hidden sm:table-cell">Created</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Comments</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pullRequests.map((pr) => (
          <TableRow key={pr.id}>
            <TableCell>
              <Link
                href={`${basePath}/pull-requests/${pr.id}`}
                className="rounded-sm font-medium text-zinc-900 hover:text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <span className="text-zinc-500">#{pr.number}</span> {pr.title}
              </Link>
            </TableCell>
            {showProject ? <TableCell>{pr.project.name}</TableCell> : null}
            {showDeveloper ? <TableCell>{pr.developer.name}</TableCell> : null}
            <TableCell className="hidden whitespace-nowrap sm:table-cell">{formatDate(pr.createdAt)}</TableCell>
            <TableCell>
              <Badge variant={PR_STATUS_BADGE[pr.status]}>{humanize(pr.status)}</Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">{pr._count.reviewComments}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
