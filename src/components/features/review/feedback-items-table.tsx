import Link from "next/link";
import type { CommentStatus, Severity } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COMMENT_STATUS_BADGE, COMMENT_STATUS_LABELS, formatDate, humanize, SEVERITY_BADGE } from "@/lib/format";

export type FeedbackRow = {
  id: string;
  comment: string;
  severity: Severity;
  status: CommentStatus;
  createdAt: Date | string;
  category: { name: string };
  reviewer: { name: string };
  pullRequest: { id: string; number: number; title: string; project: { name: string }; developer?: { name: string } };
};

/** Review comments as a table. Used by the profile page and the Review Feedback page. */
export function FeedbackItemsTable({
  items,
  basePath,
  showDeveloper,
  caption = "Review feedback",
}: {
  items: FeedbackRow[];
  basePath: string;
  showDeveloper: boolean;
  caption?: string;
}) {
  return (
    <Table>
      <TableCaption>{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Comment</TableHead>
          <TableHead>Pull request</TableHead>
          {showDeveloper ? <TableHead>Developer</TableHead> : null}
          <TableHead>Category</TableHead>
          <TableHead>Severity</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="hidden lg:table-cell">Reviewer</TableHead>
          <TableHead className="hidden sm:table-cell">Date</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id}>
            <TableCell className="max-w-xs">
              <p className="line-clamp-2">{item.comment}</p>
            </TableCell>
            <TableCell className="min-w-40">
              <Link
                href={`${basePath}/pull-requests/${item.pullRequest.id}`}
                className="rounded-sm text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                #{item.pullRequest.number} {item.pullRequest.title}
              </Link>
              <span className="block text-xs text-zinc-500">{item.pullRequest.project.name}</span>
            </TableCell>
            {showDeveloper ? <TableCell>{item.pullRequest.developer?.name}</TableCell> : null}
            <TableCell>{item.category.name}</TableCell>
            <TableCell>
              <Badge variant={SEVERITY_BADGE[item.severity]}>{humanize(item.severity)}</Badge>
            </TableCell>
            <TableCell>
              <Badge variant={COMMENT_STATUS_BADGE[item.status]}>{COMMENT_STATUS_LABELS[item.status]}</Badge>
            </TableCell>
            <TableCell className="hidden lg:table-cell">{item.reviewer.name}</TableCell>
            <TableCell className="hidden whitespace-nowrap sm:table-cell">{formatDate(item.createdAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
