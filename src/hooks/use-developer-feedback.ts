"use client";

import { useQuery } from "@tanstack/react-query";
import {
  getDeveloperFeedbackSummaryAction,
  getDeveloperImprovementTrendAction,
  getDeveloperLearningRecommendationsAction,
} from "@/actions/feedback.actions";
import { queryKeys, unwrapResult } from "@/hooks/query-keys";

/** Recurring-feedback summary per category for one developer. */
export function useDeveloperFeedbackSummary(developerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.developerFeedback(developerId ?? ""),
    queryFn: () => unwrapResult(getDeveloperFeedbackSummaryAction({ userId: developerId })),
    enabled: Boolean(developerId),
  });
}

/** Monthly category occurrences (data only, no "solved" judgement). */
export function useDeveloperImprovementTrend(developerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.developerTrend(developerId ?? ""),
    queryFn: () => unwrapResult(getDeveloperImprovementTrendAction({ userId: developerId })),
    enabled: Boolean(developerId),
  });
}

/** Learning resources for categories with recurring feedback. */
export function useLearningRecommendations(developerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.developerRecommendations(developerId ?? ""),
    queryFn: () => unwrapResult(getDeveloperLearningRecommendationsAction({ userId: developerId })),
    enabled: Boolean(developerId),
  });
}
