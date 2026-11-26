"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import { revalidateOnSuccess } from "@/lib/revalidate";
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

/** Pages that show a pull request (lists, its detail page, project counts). */
const prPaths = (pr: PullRequestSummary) => [
  "/pull-requests",
  `/pull-requests/${pr.id}`,
  "/projects",
  `/projects/${pr.project.id}`,
  "/developers",
];

/**
 * A DEVELOPER always creates pull requests for THEMSELF: whatever developerId
 * the browser sent is replaced by the id from the session (never trust the client).
 * An ADMIN chooses the developer (the service checks role + project membership).
 */
export async function createPullRequestAction(input: unknown): Promise<ActionResult<PullRequestSummary>> {
  const actor = await requireRole(["ADMIN", "DEVELOPER"]);
  const data =
    actor.role === "DEVELOPER" && typeof input === "object" && input !== null
      ? { ...input, developerId: actor.id }
      : input;
  const result = await handleAction(createPullRequestSchema, data, (values) => createPullRequest(actor, values));
  return revalidateOnSuccess(result, prPaths);
}

export async function updatePullRequestAction(input: unknown): Promise<ActionResult<PullRequestSummary>> {
  const actor = await requireRole(["ADMIN", "DEVELOPER"]);
  const result = await handleAction(updatePullRequestSchema, input, (data) => updatePullRequest(actor, data));
  return revalidateOnSuccess(result, prPaths);
}

export async function updatePullRequestStatusAction(input: unknown): Promise<ActionResult<PullRequestSummary>> {
  const actor = await requireUser();
  const result = await handleAction(updatePullRequestStatusSchema, input, (data) =>
    updatePullRequestStatus(actor, data)
  );
  return revalidateOnSuccess(result, prPaths);
}

export async function getPullRequestDetailsAction(input: unknown): Promise<ActionResult<PullRequestDetails>> {
  const actor = await requireUser();
  return handleAction(pullRequestIdSchema, input, ({ id }) => getPullRequestDetails(actor, id));
}

export async function listPullRequestsAction(input: unknown): Promise<ActionResult<PullRequestSummary[]>> {
  const actor = await requireUser();
  return handleAction(listPullRequestsSchema, input, (filter) => listPullRequests(actor, filter));
}

export async function deletePullRequestAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const actor = await requireRole(["ADMIN"]);
  const result = await handleAction(pullRequestIdSchema, input, ({ id }) => deletePullRequest(actor, id));
  return revalidateOnSuccess(result, () => ["/pull-requests", "/projects"]);
}
