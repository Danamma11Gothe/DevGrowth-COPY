import type { CommentStatus, PullRequestStatus, Severity } from "@prisma/client";
import type { BadgeVariant } from "@/components/ui/badge";
import { COMMENT_STATUS_LABELS } from "@/services/comment-status";

/**
 * Display helpers shared by server and client components.
 * Dates are formatted in UTC so the server and the browser render the same
 * text (no hydration mismatch).
 */
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDate(value: Date | string): string {
  return dateFormat.format(new Date(value));
}

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** "2026-09" -> "Sep 2026" */
export function formatMonth(month: string): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00.000Z`));
}

/** "CHANGES_REQUESTED" -> "Changes requested" */
export function humanize(value: string): string {
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const PR_STATUS_BADGE: Record<PullRequestStatus, BadgeVariant> = {
  OPEN: "info",
  IN_REVIEW: "accent",
  CHANGES_REQUESTED: "warning",
  MERGED: "success",
  CLOSED: "neutral",
};

export const COMMENT_STATUS_BADGE: Record<CommentStatus, BadgeVariant> = {
  OPEN: "info",
  RESOLVED: "success",
  DISPUTED: "warning",
  NOT_APPLICABLE: "neutral",
};

export const SEVERITY_BADGE: Record<Severity, BadgeVariant> = {
  LOW: "neutral",
  MEDIUM: "info",
  HIGH: "warning",
  CRITICAL: "danger",
};

export { COMMENT_STATUS_LABELS };
