"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import type { ActionResult } from "@/types/action-result";
import {
  createPullRequestSchema,
  listPullRequestsSchema,
  pullRequestIdSchema,
  updatePullRequestSchema,
  updatePullRequestStatusSchema,
} from "@/validations/pull-request.schema";
import {
  createPullRequest,
  deletePullRequest,
  getPullRequestDetails,
  listPullRequests,
  updatePullRequest,
  updatePullRequestStatus,
  type PullRequestDetails,
  type PullRequestSummary,
} from "@/services/pull-request.service";

export async function createPullRequestAction(
  input: unknown
): Promise<ActionResult<PullRequestSummary>> {
  const actor = await requireRole(["ADMIN", "DEVELOPER"]);
  return handleAction(createPullRequestSchema, input, (data) => createPullRequest(actor, data));
}

export async function updatePullRequestAction(
  input: unknown
): Promise<ActionResult<PullRequestSummary>> {
  const actor = await requireRole(["ADMIN", "DEVELOPER"]);
  return handleAction(updatePullRequestSchema, input, (data) => updatePullRequest(actor, data));
}

export async function updatePullRequestStatusAction(
  input: unknown
): Promise<ActionResult<PullRequestSummary>> {
  const actor = await requireUser();
  return handleAction(updatePullRequestStatusSchema, input, (data) =>
    updatePullRequestStatus(actor, data)
  );
}

export async function getPullRequestDetailsAction(
  input: unknown
): Promise<ActionResult<PullRequestDetails>> {
  const actor = await requireUser();
  return handleAction(pullRequestIdSchema, input, ({ id }) => getPullRequestDetails(actor, id));
}

export async function listPullRequestsAction(
  input: unknown
): Promise<ActionResult<PullRequestSummary[]>> {
  const actor = await requireUser();
  return handleAction(listPullRequestsSchema, input, (filter) => listPullRequests(actor, filter));
}

export async function deletePullRequestAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(pullRequestIdSchema, input, ({ id }) => deletePullRequest(actor, id));
}
