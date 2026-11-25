import type { ActionResult } from "@/types/action-result";

/** One place for TanStack Query cache keys, so invalidation is consistent. */
export const queryKeys = {
  projectMembers: (projectId: string) => ["projects", projectId, "members"] as const,
  developerFeedback: (developerId: string) => ["developers", developerId, "feedback"] as const,
  developerTrend: (developerId: string) => ["developers", developerId, "trend"] as const,
  developerRecommendations: (developerId: string) =>
    ["developers", developerId, "recommendations"] as const,
};

/**
 * TanStack Query expects a query function to THROW on failure.
 * Server actions return { success: false, error } instead, so we convert.
 */
export async function unwrapResult<T>(promise: Promise<ActionResult<T>>): Promise<T> {
  const result = await promise;
  if (!result.success) throw new Error(result.error);
  return result.data;
}
