import { z } from "zod";
import { PULL_REQUEST_STATUSES } from "@/validations/enums";
import { idField, optionalText, requiredText } from "@/validations/common";

const statusField = z.enum(PULL_REQUEST_STATUSES, { error: "Choose a valid status." });

/** `number` is NOT accepted from the client: the server assigns it per project. */
export const createPullRequestSchema = z.object({
  projectId: idField("Project"),
  developerId: idField("Developer"),
  title: requiredText("Title", 200),
  description: optionalText("Description", 5000),
  status: statusField.default("OPEN"),
});

/** Project and developer cannot be changed after creation. */
export const updatePullRequestSchema = z.object({
  id: idField("Pull request"),
  title: requiredText("Title", 200),
  description: optionalText("Description", 5000),
  status: statusField,
});

export const updatePullRequestStatusSchema = z.object({
  id: idField("Pull request"),
  status: statusField,
});

export const pullRequestIdSchema = z.object({
  id: idField("Pull request"),
});

export const listPullRequestsSchema = z.object({
  projectId: idField("Project").optional(),
});

export type CreatePullRequestFormValues = z.input<typeof createPullRequestSchema>;
export type CreatePullRequestInput = z.output<typeof createPullRequestSchema>;
export type UpdatePullRequestInput = z.output<typeof updatePullRequestSchema>;
export type UpdatePullRequestStatusInput = z.output<typeof updatePullRequestStatusSchema>;
