import type {
  CommentStatus,
  PullRequestStatus,
  ResourceType,
  Severity,
} from "@prisma/client";

/**
 * Enum values as plain arrays, so they can be used in Zod schemas and in
 * client-side forms WITHOUT bundling @prisma/client into the browser.
 * (`import type` is erased at build time.)
 *
 * `satisfies` makes TypeScript fail if these ever drift from the Prisma enums.
 */
export const PULL_REQUEST_STATUSES = [
  "OPEN",
  "IN_REVIEW",
  "CHANGES_REQUESTED",
  "MERGED",
  "CLOSED",
] as const satisfies readonly PullRequestStatus[];

export const SEVERITIES = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
] as const satisfies readonly Severity[];

export const COMMENT_STATUSES = [
  "OPEN",
  "RESOLVED",
  "DISPUTED",
  "NOT_APPLICABLE",
] as const satisfies readonly CommentStatus[];

export const RESOURCE_TYPES = [
  "ARTICLE",
  "VIDEO",
  "DOCUMENTATION",
  "COURSE",
  "TUTORIAL",
] as const satisfies readonly ResourceType[];

/** Roles an admin can create through the "create user" form. */
export const MANAGED_ROLES = ["DEVELOPER", "REVIEWER"] as const;

// Reverse check: every Prisma enum value must appear in the arrays above.
type Missing<Full, Listed> = Exclude<Full, Listed>;
const _allPrStatuses: Missing<PullRequestStatus, (typeof PULL_REQUEST_STATUSES)[number]> extends never ? true : never = true;
const _allSeverities: Missing<Severity, (typeof SEVERITIES)[number]> extends never ? true : never = true;
const _allCommentStatuses: Missing<CommentStatus, (typeof COMMENT_STATUSES)[number]> extends never ? true : never = true;
const _allResourceTypes: Missing<ResourceType, (typeof RESOURCE_TYPES)[number]> extends never ? true : never = true;
void [_allPrStatuses, _allSeverities, _allCommentStatuses, _allResourceTypes];
