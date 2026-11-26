"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { listFeedbackAction } from "@/actions/feedback.actions";
import type { FeedbackPage } from "@/services/feedback-list.service";
import type { FeedbackFilters } from "@/validations/feedback-list.schema";
import { queryKeys, unwrapResult } from "@/hooks/query-keys";

/**
 * One page of the Review Feedback table.
 * - The first page comes from the server (`initial`), so no request on load.
 * - Changing filters creates a new query key -> a new request; the previous
 *   rows stay on screen while it loads (keepPreviousData).
 * - After a comment mutation, invalidating ["feedback"] refetches it.
 */
export function useFeedbackList(filters: FeedbackFilters, initial: { filters: FeedbackFilters; page: FeedbackPage }) {
  const isInitial = JSON.stringify(filters) === JSON.stringify(initial.filters);
  return useQuery({
    queryKey: queryKeys.feedbackList(filters),
    queryFn: () => unwrapResult(listFeedbackAction(filters)),
    initialData: isInitial ? initial.page : undefined,
    placeholderData: keepPreviousData,
  });
}
