import type { CommentStatus } from "@prisma/client";

/**
 * Review comment status transitions
 * =================================
 *
 * Who is asking to change the status?
 *   ADMIN             - any admin (full access)
 *   PROJECT_REVIEWER  - a REVIEWER who is a member of the PR's project
 *                       (any reviewer on the project, not only the comment's author)
 *   PR_DEVELOPER      - the developer who owns the pull request
 *
 * | From \ To      | OPEN            | RESOLVED        | DISPUTED         | NOT_APPLICABLE  |
 * |----------------|-----------------|-----------------|------------------|-----------------|
 * | OPEN           | -               | admin, reviewer | admin, developer | admin, reviewer |
 * | DISPUTED       | admin, reviewer | admin, reviewer | -                | admin, reviewer |
 * | RESOLVED       | admin, reviewer | ✗               | ✗                | ✗               |
 * | NOT_APPLICABLE | admin, reviewer | ✗               | ✗                | -               |
 *
 * Plain English:
 * - A developer can only DISPUTE an OPEN comment on their own PR.
 * - A reviewer answers a dispute by resolving it, accepting it (NOT_APPLICABLE)
 *   or rejecting it (back to OPEN).
 * - RESOLVED and NOT_APPLICABLE are final, except that a reviewer/admin may
 *   re-open them (e.g. the fix was incomplete, or N/A was chosen by mistake).
 * - Moving to the same status is not a transition and is rejected.
 */
export type StatusChanger = "ADMIN" | "PROJECT_REVIEWER" | "PR_DEVELOPER";

const REVIEW_SIDE = ["ADMIN", "PROJECT_REVIEWER"] as const;

export const COMMENT_STATUS_TRANSITIONS: Record<
  CommentStatus,
  Partial<Record<CommentStatus, readonly StatusChanger[]>>
> = {
  OPEN: {
    RESOLVED: REVIEW_SIDE,
    NOT_APPLICABLE: REVIEW_SIDE,
    DISPUTED: ["ADMIN", "PR_DEVELOPER"],
  },
  DISPUTED: {
    OPEN: REVIEW_SIDE,
    RESOLVED: REVIEW_SIDE,
    NOT_APPLICABLE: REVIEW_SIDE,
  },
  RESOLVED: {
    OPEN: REVIEW_SIDE,
  },
  NOT_APPLICABLE: {
    OPEN: REVIEW_SIDE,
  },
};

export const COMMENT_STATUS_LABELS: Record<CommentStatus, string> = {
  OPEN: "Open",
  RESOLVED: "Resolved",
  DISPUTED: "Disputed",
  NOT_APPLICABLE: "Not applicable",
};

export type TransitionCheck = { allowed: true } | { allowed: false; reason: string };

const ALL_STATUSES: CommentStatus[] = ["OPEN", "RESOLVED", "DISPUTED", "NOT_APPLICABLE"];

/** Target statuses this actor may move a comment to (used to show only valid buttons). */
export function allowedTransitions(
  from: CommentStatus,
  changers: readonly StatusChanger[]
): CommentStatus[] {
  return ALL_STATUSES.filter((to) => checkStatusTransition(from, to, changers).allowed);
}

/** Button text for "move to this status". */
export const TRANSITION_ACTION_LABELS: Record<CommentStatus, string> = {
  OPEN: "Reopen",
  RESOLVED: "Resolve",
  DISPUTED: "Dispute",
  NOT_APPLICABLE: "Mark not applicable",
};

/** Pure function: no database, easy to unit test. */
export function checkStatusTransition(
  from: CommentStatus,
  to: CommentStatus,
  changers: readonly StatusChanger[]
): TransitionCheck {
  const label = (s: CommentStatus) => `"${COMMENT_STATUS_LABELS[s]}"`;

  if (from === to) {
    return { allowed: false, reason: `The comment is already ${label(to)}.` };
  }
  const allowedChangers = COMMENT_STATUS_TRANSITIONS[from][to];
  if (!allowedChangers) {
    return {
      allowed: false,
      reason: `A comment cannot move from ${label(from)} to ${label(to)}.`,
    };
  }
  if (!changers.some((c) => allowedChangers.includes(c))) {
    return {
      allowed: false,
      reason: `You are not allowed to move this comment from ${label(from)} to ${label(to)}.`,
    };
  }
  return { allowed: true };
}
