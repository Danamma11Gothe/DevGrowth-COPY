"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getReviewThreadAction } from "@/actions/review-comment.actions";
import type { ReviewThread } from "@/services/review-comment.service";
import { queryKeys, unwrapResult } from "@/hooks/query-keys";

/**
 * The comment list of one pull request.
 * `initialData` comes from the Server Component, so the first render needs no
 * extra request. After a mutation, call `refresh()`: it refetches this thread
 * and marks every feedback-table query as stale.
 */
export function useReviewThread(pullRequestId: string, initialData: ReviewThread) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.reviewThread(pullRequestId),
    queryFn: () => unwrapResult(getReviewThreadAction({ pullRequestId })),
    initialData,
  });

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.reviewThread(pullRequestId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.feedbackAll }),
    ]);
  }

  return { ...query, refresh };
}
