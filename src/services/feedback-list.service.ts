import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { containsText } from "@/lib/db-provider";
import type { Actor } from "@/types/actor";
import { isAdmin, projectScope, pullRequestScope } from "@/authorization/policies";
import type { FeedbackFilters } from "@/validations/feedback-list.schema";

/**
 * Review Feedback list
 * --------------------
 * Every query starts from pullRequestScope(actor):
 *   ADMIN     -> all comments
 *   REVIEWER  -> comments on PRs in their projects
 *   DEVELOPER -> comments on THEIR OWN PRs (the developerId filter is ignored)
 * Then the optional filters are added with AND, so a filter can only ever
 * narrow the result, never widen it.
 */

const feedbackItemSelect = {
  id: true,
  comment: true,
  severity: true,
  status: true,
  createdAt: true,
  category: { select: { id: true, name: true } },
  reviewer: { select: { id: true, name: true } },
  pullRequest: {
    select: {
      id: true,
      number: true,
      title: true,
      project: { select: { id: true, name: true } },
      developer: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.ReviewCommentSelect;

export type FeedbackListItem = Prisma.ReviewCommentGetPayload<{ select: typeof feedbackItemSelect }>;

export type FeedbackPage = {
  items: FeedbackListItem[];
  total: number;
  /** The page actually returned (clamped to the last page). */
  page: number;
  pageSize: number;
  pageCount: number;
  /** The filters that were applied (developerId removed for developers). */
  filters: FeedbackFilters;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dates are whole days in UTC; "to" is inclusive (the whole day counts). */
function dateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
    ...(to ? { lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + DAY_MS) } : {}),
  };
}

export async function listFeedback(actor: Actor, input: FeedbackFilters): Promise<FeedbackPage> {
  // Developers always see only their own feedback: ignore any developerId sent.
  const filters: FeedbackFilters =
    actor.role === "DEVELOPER" ? { ...input, developerId: undefined } : input;

  const where: Prisma.ReviewCommentWhereInput = {
    AND: [
      { pullRequest: pullRequestScope(actor) },
      filters.developerId ? { pullRequest: { developerId: filters.developerId } } : {},
      filters.projectId ? { pullRequest: { projectId: filters.projectId } } : {},
      filters.categoryId ? { categoryId: filters.categoryId } : {},
      filters.severity ? { severity: filters.severity } : {},
      filters.status ? { status: filters.status } : {},
      { createdAt: dateRange(filters.from, filters.to) },
      // Case-insensitive on SQLite (local) and PostgreSQL (production).
      filters.q
        ? {
            OR: [
              { comment: containsText(filters.q) },
              { pullRequest: { title: containsText(filters.q) } },
            ],
          }
        : {},
    ],
  };

  const total = await db.reviewComment.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);

  const items = await db.reviewComment.findMany({
    where,
    select: feedbackItemSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * filters.pageSize,
    take: filters.pageSize,
  });

  return { items, total, page, pageSize: filters.pageSize, pageCount, filters: { ...filters, page } };
}

export type FeedbackFilterOptions = {
  developers: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  categories: { id: string; name: string }[];
};

/** Dropdown options, limited to what the actor is allowed to see. */
export async function getFeedbackFilterOptions(actor: Actor): Promise<FeedbackFilterOptions> {
  const [projects, categories, developers] = await Promise.all([
    db.project.findMany({
      where: projectScope(actor),
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.mistakeCategory.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    actor.role === "DEVELOPER"
      ? Promise.resolve([])
      : db.user.findMany({
          where: {
            role: "DEVELOPER",
            ...(isAdmin(actor)
              ? {}
              : { projectMemberships: { some: { project: projectScope(actor) } } }),
          },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        }),
  ]);
  return { projects, categories, developers };
}
