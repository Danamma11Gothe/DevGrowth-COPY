import Link from "next/link";
import { GitPullRequest, MessageSquareText } from "lucide-react";
import type { RecentComment, RecentPullRequest } from "@/services/analytics.service";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { COMMENT_STATUS_BADGE, COMMENT_STATUS_LABELS, formatDate, humanize, PR_STATUS_BADGE } from "@/lib/format";

const rowLink =
  "rounded-sm font-medium text-zinc-900 hover:text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

/** Pull requests ordered by date (never by amount of feedback). */
export function RecentPullRequestsList({
  pullRequests,
  basePath,
  emptyText = "No pull requests yet.",
}: {
  pullRequests: RecentPullRequest[];
  basePath: string;
  emptyText?: string;
}) {
  if (pullRequests.length === 0) return <EmptyState icon={GitPullRequest} title={emptyText} />;
  return (
    <ul className="divide-y divide-zinc-100">
      {pullRequests.map((pr) => (
        <li key={pr.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
          <Link href={`${basePath}/pull-requests/${pr.id}`} className={rowLink}>
            <span className="text-zinc-500">#{pr.number}</span> {pr.title}
          </Link>
          <span className="text-zinc-500">
            {pr.project.name} · {pr.developer.name} · {formatDate(pr.createdAt)}
          </span>
          <Badge variant={PR_STATUS_BADGE[pr.status]} className="ml-auto">
            {humanize(pr.status)}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export function RecentCommentsList({
  comments,
  basePath,
  emptyText = "No review comments yet.",
}: {
  comments: RecentComment[];
  basePath: string;
  emptyText?: string;
}) {
  if (comments.length === 0) return <EmptyState icon={MessageSquareText} title={emptyText} />;
  return (
    <ul className="divide-y divide-zinc-100">
      {comments.map((c) => (
        <li key={c.id} className="space-y-1 py-2.5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`${basePath}/pull-requests/${c.pullRequest.id}`} className={rowLink}>
              #{c.pullRequest.number} {c.pullRequest.title}
            </Link>
            <Badge>{c.category.name}</Badge>
            <Badge variant={COMMENT_STATUS_BADGE[c.status]}>{COMMENT_STATUS_LABELS[c.status]}</Badge>
          </div>
          <p className="line-clamp-2 text-zinc-700">{c.comment}</p>
          <p className="text-xs text-zinc-500">
            {c.reviewer.name} · {c.pullRequest.project.name} · {formatDate(c.createdAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}
