"use server";

import { requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import type { ActionResult } from "@/types/action-result";
import { userIdSchema } from "@/validations/developer.schema";
import {
  getDeveloperFeedbackSummary,
  getDeveloperImprovementTrend,
  getDeveloperLearningRecommendations,
  type DeveloperFeedbackSummary,
  type ImprovementTrend,
  type LearningRecommendations,
} from "@/services/feedback-analysis.service";

/*
 * Read-only feedback analytics for one developer.
 * Allowed: ADMIN, the developer themself, or a REVIEWER sharing a project
 * (checked in the service via assertCanViewUser).
 */

export async function getDeveloperFeedbackSummaryAction(
  input: unknown
): Promise<ActionResult<DeveloperFeedbackSummary>> {
  const actor = await requireUser();
  return handleAction(userIdSchema, input, ({ userId }) =>
    getDeveloperFeedbackSummary(actor, userId)
  );
}

export async function getDeveloperImprovementTrendAction(
  input: unknown
): Promise<ActionResult<ImprovementTrend>> {
  const actor = await requireUser();
  return handleAction(userIdSchema, input, ({ userId }) =>
    getDeveloperImprovementTrend(actor, userId)
  );
}

export async function getDeveloperLearningRecommendationsAction(
  input: unknown
): Promise<ActionResult<LearningRecommendations>> {
  const actor = await requireUser();
  return handleAction(userIdSchema, input, ({ userId }) =>
    getDeveloperLearningRecommendations(actor, userId)
  );
}
