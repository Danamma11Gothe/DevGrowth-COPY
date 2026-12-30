"use client";

import { useTransition } from "react";
import type { GithubSyncStatus } from "@prisma/client";
import { RefreshCw } from "lucide-react";
import { retryGithubCommentSyncAction } from "@/actions/review-comment.actions";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/toast";

/**
 * Small GitHub line under a review comment. Rendered only when the PR is on GitHub:
 *   SYNCED      "View on GitHub" (new tab)
 *   FAILED      the short error + Retry (when `canRetry`)
 *   NOT_SYNCED  muted "Not on GitHub" + Retry (when `canRetry`)
 */
export function GithubCommentIndicator({
  commentId,
  status,
  url,
  error,
  canRetry,
  onRetried,
}: {
  commentId: string;
  status: GithubSyncStatus;
  url: string | null;
  error: string | null;
  /** ADMIN or the comment's author (the server re-checks). */
  canRetry: boolean;
  /** Reload the thread after a retry. */
  onRetried: () => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();

  if (status === "SYNCED" && url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
      >
        View on GitHub <span aria-hidden>↗</span>
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }

  function retry() {
    startTransition(async () => {
      const result = await retryGithubCommentSyncAction({ id: commentId });
      if (!result.success) showToast("error", result.error);
      else if (result.data.result === "synced") showToast("success", "Comment posted to GitHub");
      else if (result.data.result === "failed") showToast("error", `GitHub sync failed: ${result.data.message}`);
      else showToast("info", result.data.reason);
      await onRetried();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {status === "FAILED" ? (
        <span className="text-red-700">GitHub sync failed: {error ?? "Unknown error."}</span>
      ) : (
        <span className="text-zinc-500">Not on GitHub</span>
      )}
      {canRetry ? (
        <Button
          size="sm"
          variant="secondary"
          icon={RefreshCw}
          loading={pending}
          className="h-7 px-2 text-xs"
          aria-label="Retry posting this comment to GitHub"
          onClick={retry}
        >
          Retry
        </Button>
      ) : null}
    </div>
  );
}
