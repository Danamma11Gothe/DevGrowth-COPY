"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GithubSyncStatus } from "@prisma/client";
import { RefreshCw } from "lucide-react";
import { retryGithubSyncAction } from "@/actions/pull-request.actions";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/toast";

/**
 * The GitHub copy of a pull request, on its detail page:
 *   SYNCED      "GitHub PR #N" link (new tab)
 *   FAILED      the saved error + "Retry GitHub sync" (when `canRetry`)
 *   NOT_SYNCED  muted "Not on GitHub"
 */
export function GithubSyncPanel({
  pullRequestId,
  status,
  number,
  url,
  error,
  canRetry,
}: {
  pullRequestId: string;
  status: GithubSyncStatus;
  number: number | null;
  url: string | null;
  error: string | null;
  /** ADMIN or the PR's developer, and the PR is not MERGED/CLOSED (the server re-checks). */
  canRetry: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (status === "SYNCED" && number !== null && url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
      >
        GitHub PR #{number} <span aria-hidden>↗</span>
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }

  if (status === "FAILED") {
    return (
      <div className="space-y-3">
        <p className="text-red-700">Sync failed: {error ?? "Unknown error."}</p>
        {canRetry ? (
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await retryGithubSyncAction({ id: pullRequestId });
                if (!result.success) showToast("error", result.error);
                else if (result.data.result === "synced") showToast("success", `Opened on GitHub as #${result.data.number}`);
                else if (result.data.result === "failed") showToast("error", `GitHub sync failed: ${result.data.message}`);
                else showToast("info", result.data.reason);
                router.refresh();
              })
            }
          >
            Retry GitHub sync
          </Button>
        ) : null}
      </div>
    );
  }

  return <span className="text-zinc-500">Not on GitHub</span>;
}
