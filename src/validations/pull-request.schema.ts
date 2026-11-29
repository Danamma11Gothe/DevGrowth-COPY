import { z } from "zod";
import { PULL_REQUEST_STATUSES } from "@/validations/enums";
import { idField, optionalText, requiredText } from "@/validations/common";

const statusField = z.enum(PULL_REQUEST_STATUSES, { error: "Choose a valid status." });

export const BRANCH_NAME_ERROR =
  "Enter a valid branch name, e.g. feature/login (no spaces or ~ ^ : ? * [ \\ characters).";
export const SAME_BRANCH_ERROR = "From Branch and To Branch must be different.";

/**
 * A git branch name typed by the developer (no GitHub lookup yet).
 * Simplified git ref-name rules: no whitespace or control characters,
 * none of ~ ^ : ? * [ \, no "..", "//" or "@{", cannot start with "-", "/" or
 * ".", cannot end with "/", "." or ".lock", and cannot be just "@".
 * Case is kept: git branch names are case-sensitive.
 */
function branchField(label: string) {
  return requiredText(label, 255).refine(
    (name) =>
      !/[\s\x00-\x1f\x7f~^:?*[\\]/.test(name) &&
      !/\.\.|\/\/|@\{/.test(name) &&
      !/^[-/.]/.test(name) &&
      !/(\/|\.|\.lock)$/.test(name) &&
      name !== "@",
    { message: BRANCH_NAME_ERROR }
  );
}

/** Optional id from a <select>: "" / null / undefined -> null. */
function optionalId(label: string) {
  return z
    .string({ error: `${label} must be text.` })
    .trim()
    .nullish()
    .transform((value) => (value ? value : null));
}

const createPullRequestFields = z.object({
  projectId: idField("Project"),
  developerId: idField("Developer"),
  title: requiredText("Title", 200),
  description: optionalText("Description", 5000),
  status: statusField.default("OPEN"),
  sourceBranch: branchField("From Branch"),
  targetBranch: branchField("To Branch"),
  /** Must be a REVIEWER who is a member of the project (checked by the service). */
  reviewerId: optionalId("Reviewer"),
});

const branchPair = createPullRequestFields.pick({ sourceBranch: true, targetBranch: true });

/**
 * `number` is NOT accepted from the client: the server assigns it per project.
 * The repository is NOT accepted either: it always comes from the project.
 */
export const createPullRequestSchema = createPullRequestFields.refine(
  (pr) => pr.sourceBranch !== pr.targetBranch,
  {
    message: SAME_BRANCH_ERROR,
    path: ["targetBranch"],
    // show this as soon as both branch names are valid, even if other fields are not yet
    when: (payload) => branchPair.safeParse(payload.value).success,
  }
);

/** Project, developer, branches and reviewer cannot be changed after creation. */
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
