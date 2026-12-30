"use client";

import { useState, useTransition } from "react";
import type { CommentStatus } from "@prisma/client";
import { CheckCircle2, MessageSquareText, RotateCcw, ShieldQuestion, XCircle, type LucideIcon } from "lucide-react";
import { changeReviewCommentStatusAction } from "@/actions/review-comment.actions";
import type { RecurringFeedbackResult } from "@/services/feedback-analysis.service";
import type { ReviewThread, ReviewThreadComment, SavedReviewComment } from "@/services/review-comment.service";
import { TRANSITION_ACTION_LABELS } from "@/services/comment-status";
import { useReviewThread } from "@/hooks/use-review-thread";
import { COMMENT_STATUS_BADGE, COMMENT_STATUS_LABELS, formatDate, humanize, SEVERITY_BADGE } from "@/lib/format";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, panelSurface } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { AddReviewCommentForm } from "@/components/features/review/add-review-comment-form";
import { EditReviewCommentForm } from "@/components/features/review/edit-review-comment-form";
import { RecurringResultCard } from "@/components/features/review/recurring-result";
import { GithubCommentIndicator } from "@/components/features/review/github-comment-indicator";
import { showToast } from "@/components/ui/toast";

type Category = { id: string; name: string };

/** Status buttons: colour AND a text label AND an icon (never colour-only). */
const STATUS_BUTTON_VARIANT: Record<CommentStatus, ButtonVariant> = {
  RESOLVED: "success",
  DISPUTED: "warning",
  NOT_APPLICABLE: "neutral",
  OPEN: "secondary", // "Reopen"
};
const STATUS_BUTTON_ICON: Record<CommentStatus, LucideIcon> = {
  RESOLVED: CheckCircle2,
  DISPUTED: ShieldQuestion,
  NOT_APPLICABLE: XCircle,
  OPEN: RotateCcw,
};

/**
 * Review comments of one PR (interactive, so TanStack Query is used here).
 * Every button shown comes from the server's per-comment permissions; the
 * server action checks again when it is pressed.
 */
export function ReviewCommentsPanel({
  pullRequestId,
  initialThread,
  categories,
}: {
  pullRequestId: string;
  initialThread: ReviewThread;
  categories: Category[];
}) {
  const { data: thread, isFetching, isError, error, refresh } = useReviewThread(pullRequestId, initialThread);
  const [recurring, setRecurring] = useState<RecurringFeedbackResult | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function afterSave(saved: SavedReviewComment, text: string) {
    setNotice({ type: "success", text });
    setRecurring(saved.analysis);
    await refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Review comments</CardTitle>
        <CardDescription>
          {thread.comments.length} comment{thread.comments.length === 1 ? "" : "s"}
          {isFetching ? " · refreshing…" : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError ? <Alert variant="error">{error instanceof Error ? error.message : "Could not load comments."}</Alert> : null}
        {notice ? <Alert variant={notice.type}>{notice.text}</Alert> : null}
        {recurring ? <RecurringResultCard result={recurring} /> : null}

        {thread.comments.length === 0 ? (
          <EmptyState icon={MessageSquareText} title="No review comments yet" />
        ) : (
          <ol className="space-y-3">
            {thread.comments.map((comment) => (
              <CommentItem
                key={comment.id}
                comment={comment}
                categories={categories}
                pullRequestOnGithub={thread.pullRequestOnGithub}
                onGithubRetried={refresh}
                onSaved={(saved) => afterSave(saved, "Comment updated.")}
                onStatusChanged={async (status) => {
                  setRecurring(null);
                  setNotice({ type: "success", text: `Comment marked "${COMMENT_STATUS_LABELS[status]}".` });
                  await refresh();
                }}
                onError={(text) => setNotice({ type: "error", text })}
              />
            ))}
          </ol>
        )}
        {isFetching && thread.comments.length === 0 ? <Skeleton className="h-16 w-full" /> : null}

        {thread.canComment ? (
          <div className="border-t border-zinc-200 pt-4">
            <h3 className="mb-3 text-sm font-semibold text-zinc-900">Add a review comment</h3>
            <AddReviewCommentForm
              pullRequestId={pullRequestId}
              categories={categories}
              onSaved={(saved) => {
                // GitHub toast only when the PR is on GitHub (skipped = no GitHub message)
                if (saved.github.result === "synced") showToast("success", "Comment added and posted to GitHub");
                else if (saved.github.result === "failed") {
                  showToast("warning", `Comment added. GitHub sync failed: ${saved.github.message}`);
                }
                return afterSave(saved, "Comment added.");
              }}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function CommentItem({
  comment,
  categories,
  pullRequestOnGithub,
  onGithubRetried,
  onSaved,
  onStatusChanged,
  onError,
}: {
  comment: ReviewThreadComment;
  categories: Category[];
  pullRequestOnGithub: boolean;
  onGithubRetried: () => Promise<void>;
  onSaved: (saved: SavedReviewComment) => void;
  onStatusChanged: (status: CommentStatus) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();

  function changeStatus(status: CommentStatus) {
    startTransition(async () => {
      const result = await changeReviewCommentStatusAction({ id: comment.id, status });
      if (result.success) await onStatusChanged(status);
      else onError(result.error);
    });
  }

  return (
    <li className={panelSurface}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-zinc-900">{comment.reviewer.name}</span>
        <span className="text-zinc-400" aria-hidden>
          ·
        </span>
        <time className="text-zinc-500" dateTime={new Date(comment.createdAt).toISOString()}>
          {formatDate(comment.createdAt)}
        </time>
        <span className="ml-auto flex flex-wrap gap-1">
          <Badge>{comment.category.name}</Badge>
          <Badge variant={SEVERITY_BADGE[comment.severity]}>{humanize(comment.severity)}</Badge>
          <Badge variant={COMMENT_STATUS_BADGE[comment.status]}>{COMMENT_STATUS_LABELS[comment.status]}</Badge>
        </span>
      </div>

      {editing ? (
        <div className="mt-3">
          <EditReviewCommentForm
            comment={comment}
            categories={categories}
            onCancel={() => setEditing(false)}
            onSaved={(saved) => {
              setEditing(false);
              onSaved(saved);
            }}
          />
        </div>
      ) : (
        <p className="mt-2 whitespace-pre-line text-sm text-zinc-800">{comment.comment}</p>
      )}

      {/* PRs that are not on GitHub show nothing extra */}
      {pullRequestOnGithub && !editing ? (
        <div className="mt-2">
          <GithubCommentIndicator
            commentId={comment.id}
            status={comment.githubSyncStatus}
            url={comment.githubCommentUrl}
            error={comment.githubSyncError}
            canRetry={comment.canEdit}
            onRetried={onGithubRetried}
          />
        </div>
      ) : null}

      {!editing && (comment.allowedStatuses.length > 0 || comment.canEdit) ? (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Comment actions">
          {comment.allowedStatuses.map((status) => (
            <Button
              key={status}
              size="sm"
              variant={STATUS_BUTTON_VARIANT[status]}
              icon={STATUS_BUTTON_ICON[status]}
              disabled={pending}
              onClick={() => changeStatus(status)}
            >
              {TRANSITION_ACTION_LABELS[status]}
            </Button>
          ))}
          {comment.canEdit ? (
            <Button size="sm" variant="edit" disabled={pending} onClick={() => setEditing(true)}>
              Edit
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
