import type { Prisma, PullRequestStatus } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import { forbidden } from "@/lib/errors";
import { assertCanViewUser, isAdmin, projectScope, pullRequestScope } from "@/authorization/policies";
import {
  getLearningRecommendations,
  IMPROVEMENT_TREND_NOTE,
  monthKey,
  monthRange,
  RECURRING_CRITERIA,
  RECURRING_THRESHOLD,
  summarizeCategoryFeedback,
  type LearningRecommendation,
  type MatchedPullRequest,
  type RecommendedResource,
} from "@/services/feedback-analysis.service";

/**
 * Analytics: dashboards, Team Insights and the Recurring Issues list.
 *
 * Rules (tested):
 * - Every query is limited by the actor's scope (admin all, reviewer their
 *   projects, developer their own pull requests).
 * - NO RANKING: team outputs contain categories and counts only — never a list
 *   of developers sorted by how much feedback they received. The recurring list
 *   is sorted alphabetically (category, then developer).
 * - DATA ONLY: nothing is ever labelled "solved"; a quiet month is just zero.
 * - NOT_APPLICABLE comments are excluded from counts; DISPUTED are counted but flagged.
 */

export const TREND_MONTHS = 6;

/** "Awaiting review" (reviewer dashboard) = PRs in the reviewer's projects with one of these statuses. */
export const AWAITING_REVIEW_STATUSES = ["OPEN", "IN_REVIEW"] as const satisfies readonly PullRequestStatus[];
export const AWAITING_REVIEW_DEFINITION =
  "Awaiting review = pull requests in your projects whose status is Open or In review.";

const COUNTED: Prisma.ReviewCommentWhereInput = { status: { not: "NOT_APPLICABLE" } };

function commentsInScope(scope: Prisma.PullRequestWhereInput): Prisma.ReviewCommentWhereInput {
  return { AND: [COUNTED, { pullRequest: scope }] };
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

export type CategoryCount = {
  categoryId: string;
  categoryName: string;
  /** Counted comments (Not applicable excluded). */
  commentCount: number;
  /** Different pull requests with feedback in this category. */
  distinctPullRequestCount: number;
};

/** Per-category counts. With includeEmpty, categories with no feedback are listed with 0. */
async function categoryCounts(
  where: Prisma.ReviewCommentWhereInput,
  includeEmpty: boolean
): Promise<CategoryCount[]> {
  const [rows, categories] = await Promise.all([
    db.reviewComment.findMany({ where, select: { pullRequestId: true, categoryId: true } }),
    db.mistakeCategory.findMany({ select: { id: true, name: true } }),
  ]);
  const byCategory = new Map<string, { comments: number; prs: Set<string> }>();
  for (const row of rows) {
    const entry = byCategory.get(row.categoryId) ?? { comments: 0, prs: new Set<string>() };
    entry.comments += 1;
    entry.prs.add(row.pullRequestId);
    byCategory.set(row.categoryId, entry);
  }
  return categories
    .map((c) => ({
      categoryId: c.id,
      categoryName: c.name,
      commentCount: byCategory.get(c.id)?.comments ?? 0,
      distinctPullRequestCount: byCategory.get(c.id)?.prs.size ?? 0,
    }))
    .filter((c) => includeEmpty || c.commentCount > 0)
    .sort(
      (a, b) =>
        b.distinctPullRequestCount - a.distinctPullRequestCount ||
        b.commentCount - a.commentCount ||
        a.categoryName.localeCompare(b.categoryName)
    );
}

export type MonthlyPoint = {
  month: string;
  /** Different pull requests that received (counted) feedback in that month. */
  distinctPullRequestCount: number;
  commentCount: number;
};

/** Last `months` calendar months (UTC), including empty months as zero. */
async function monthlyTrend(
  where: Prisma.ReviewCommentWhereInput,
  now: Date,
  months = TREND_MONTHS
): Promise<MonthlyPoint[]> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const rows = await db.reviewComment.findMany({
    where: { AND: [where, { createdAt: { gte: from } }] },
    select: { createdAt: true, pullRequestId: true },
  });
  const buckets = new Map<string, { prs: Set<string>; comments: number }>();
  for (const row of rows) {
    const key = monthKey(row.createdAt);
    const bucket = buckets.get(key) ?? { prs: new Set<string>(), comments: 0 };
    bucket.prs.add(row.pullRequestId);
    bucket.comments += 1;
    buckets.set(key, bucket);
  }
  return monthRange(from, now).map((month) => ({
    month,
    distinctPullRequestCount: buckets.get(month)?.prs.size ?? 0,
    commentCount: buckets.get(month)?.comments ?? 0,
  }));
}

type RecurringPair = {
  developer: { id: string; name: string };
  category: { id: string; name: string };
  latestOccurrence: Date;
  summary: ReturnType<typeof summarizeCategoryFeedback>;
};

/** Every (developer, category) pair with recurring feedback inside the scope. */
async function recurringPairs(scope: Prisma.PullRequestWhereInput): Promise<RecurringPair[]> {
  const rows = await db.reviewComment.findMany({
    where: commentsInScope(scope),
    select: {
      status: true,
      createdAt: true,
      category: { select: { id: true, name: true } },
      pullRequest: {
        select: {
          id: true,
          number: true,
          title: true,
          project: { select: { id: true, name: true } },
          developer: { select: { id: true, name: true } },
        },
      },
    },
  });

  const groups = new Map<string, { developer: RecurringPair["developer"]; category: RecurringPair["category"]; latest: Date; rows: typeof rows }>();
  for (const row of rows) {
    const key = `${row.pullRequest.developer.id}|${row.category.id}`;
    const group = groups.get(key) ?? { developer: row.pullRequest.developer, category: row.category, latest: row.createdAt, rows: [] };
    group.rows.push(row);
    if (row.createdAt > group.latest) group.latest = row.createdAt;
    groups.set(key, group);
  }

  const pairs: RecurringPair[] = [];
  for (const group of groups.values()) {
    const summary = summarizeCategoryFeedback(group.developer.id, group.category, group.rows);
    if (summary.isRecurring) {
      pairs.push({ developer: group.developer, category: group.category, latestOccurrence: group.latest, summary });
    }
  }
  return pairs;
}

async function resourcesFor(categoryIds: string[], perCategory: number): Promise<Map<string, RecommendedResource[]>> {
  const resources = await db.learningResource.findMany({
    where: { categoryId: { in: categoryIds } },
    select: { id: true, title: true, description: true, url: true, resourceType: true, categoryId: true },
    orderBy: { title: "asc" },
  });
  const map = new Map<string, RecommendedResource[]>();
  for (const { categoryId, ...resource } of resources) {
    const list = map.get(categoryId) ?? [];
    if (list.length < perCategory) list.push(resource);
    map.set(categoryId, list);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Recurring Issues list (all roles, scoped)
// ---------------------------------------------------------------------------

export type RecurringIssue = {
  developer: { id: string; name: string };
  category: { id: string; name: string };
  distinctPullRequestCount: number;
  totalCommentCount: number;
  disputedCommentCount: number;
  hasDisputedComments: boolean;
  latestOccurrence: Date;
  matchedPullRequests: MatchedPullRequest[];
  recommendations: RecommendedResource[];
};

export type RecurringIssueList = {
  issues: RecurringIssue[];
  threshold: typeof RECURRING_THRESHOLD;
  criteria: string;
};

export async function listRecurringIssues(actor: Actor): Promise<RecurringIssueList> {
  const pairs = await recurringPairs(pullRequestScope(actor));
  const resources = await resourcesFor([...new Set(pairs.map((p) => p.category.id))], 3);

  const issues = pairs
    .map((p) => ({
      developer: p.developer,
      category: p.category,
      distinctPullRequestCount: p.summary.distinctPullRequestCount,
      totalCommentCount: p.summary.totalCommentCount,
      disputedCommentCount: p.summary.disputedCommentCount,
      hasDisputedComments: p.summary.hasDisputedComments,
      latestOccurrence: p.latestOccurrence,
      matchedPullRequests: p.summary.matchedPullRequests,
      recommendations: resources.get(p.category.id) ?? [],
    }))
    // Alphabetical on purpose: never rank developers by amount of feedback.
    .sort((a, b) => a.category.name.localeCompare(b.category.name) || a.developer.name.localeCompare(b.developer.name));

  return { issues, threshold: RECURRING_THRESHOLD, criteria: RECURRING_CRITERIA };
}

// ---------------------------------------------------------------------------
// Team Insights (admin + reviewer) — categories and counts only
// ---------------------------------------------------------------------------

export type LearningNeed = {
  categoryId: string;
  categoryName: string;
  /** How many developer+category pairs are recurring in this category. */
  recurringIssueCount: number;
  resourceCount: number;
  resources: RecommendedResource[];
};

export type TeamInsights = {
  scope: "ALL_PROJECTS" | "YOUR_PROJECTS";
  /** Every category, most feedback first (by distinct PRs). */
  categories: CategoryCount[];
  mostCommon: CategoryCount[];
  /** Fewest distinct PRs first, including categories with no feedback. */
  leastFrequent: CategoryCount[];
  monthlyTrend: MonthlyPoint[];
  recurring: {
    totalRecurringIssues: number;
    developersWithRecurringFeedback: number;
    byCategory: { categoryId: string; categoryName: string; recurringIssueCount: number }[];
  };
  learningNeeds: LearningNeed[];
  note: string;
};

export async function getTeamInsights(actor: Actor, now: Date = new Date()): Promise<TeamInsights> {
  if (actor.role === "DEVELOPER") throw forbidden("Team insights are for admins and reviewers.");
  const scope = pullRequestScope(actor);
  const where = commentsInScope(scope);

  const [categories, trend, pairs] = await Promise.all([
    categoryCounts(where, true),
    monthlyTrend(where, now),
    recurringPairs(scope),
  ]);

  const recurringByCategory = new Map<string, { categoryName: string; count: number }>();
  for (const pair of pairs) {
    const entry = recurringByCategory.get(pair.category.id) ?? { categoryName: pair.category.name, count: 0 };
    entry.count += 1;
    recurringByCategory.set(pair.category.id, entry);
  }
  const byCategory = [...recurringByCategory.entries()]
    .map(([categoryId, v]) => ({ categoryId, categoryName: v.categoryName, recurringIssueCount: v.count }))
    .sort((a, b) => b.recurringIssueCount - a.recurringIssueCount || a.categoryName.localeCompare(b.categoryName));

  const resourceCounts = await db.learningResource.groupBy({ by: ["categoryId"], _count: { _all: true } });
  const resourceCountBy = new Map(resourceCounts.map((r) => [r.categoryId, r._count._all]));
  const resources = await resourcesFor(byCategory.map((c) => c.categoryId), 3);

  return {
    scope: isAdmin(actor) ? "ALL_PROJECTS" : "YOUR_PROJECTS",
    categories,
    mostCommon: categories.filter((c) => c.commentCount > 0).slice(0, 5),
    leastFrequent: [...categories].reverse().slice(0, 5),
    monthlyTrend: trend,
    recurring: {
      totalRecurringIssues: pairs.length,
      developersWithRecurringFeedback: new Set(pairs.map((p) => p.developer.id)).size,
      byCategory,
    },
    learningNeeds: byCategory.map((c) => ({
      ...c,
      resourceCount: resourceCountBy.get(c.categoryId) ?? 0,
      resources: resources.get(c.categoryId) ?? [],
    })),
    note: IMPROVEMENT_TREND_NOTE,
  };
}

/**
 * One developer's monthly trend for the profile chart, limited to what the
 * viewer may see (a reviewer only counts PRs from their own projects).
 */
export async function getDeveloperMonthlyTrend(
  actor: Actor,
  developerId: string,
  now: Date = new Date()
): Promise<MonthlyPoint[]> {
  await assertCanViewUser(db, actor, developerId);
  return monthlyTrend(commentsInScope({ AND: [{ developerId }, pullRequestScope(actor)] }), now);
}

// ---------------------------------------------------------------------------
// Dashboards
// ---------------------------------------------------------------------------

const recentPullRequestSelect = {
  id: true,
  number: true,
  title: true,
  status: true,
  createdAt: true,
  project: { select: { id: true, name: true } },
  developer: { select: { id: true, name: true } },
} satisfies Prisma.PullRequestSelect;

const recentCommentSelect = {
  id: true,
  comment: true,
  severity: true,
  status: true,
  createdAt: true,
  category: { select: { id: true, name: true } },
  reviewer: { select: { id: true, name: true } },
  pullRequest: { select: { id: true, number: true, title: true, project: { select: { name: true } } } },
} satisfies Prisma.ReviewCommentSelect;

export type RecentPullRequest = Prisma.PullRequestGetPayload<{ select: typeof recentPullRequestSelect }>;
export type RecentComment = Prisma.ReviewCommentGetPayload<{ select: typeof recentCommentSelect }>;

export type AdminDashboard = {
  totals: {
    projects: number;
    developers: number;
    reviewers: number;
    pullRequests: number;
    reviewComments: number;
    /** Categories with recurring feedback for at least one developer. */
    recurringCategories: number;
  };
  mostCommonCategories: CategoryCount[];
  recentPullRequests: RecentPullRequest[];
  recentComments: RecentComment[];
  monthlyTrend: MonthlyPoint[];
};

export async function getAdminDashboard(actor: Actor, now: Date = new Date()): Promise<AdminDashboard> {
  if (!isAdmin(actor)) throw forbidden("Only admins can see the admin dashboard.");
  const [projects, developers, reviewers, pullRequests, reviewComments, pairs, common, recentPullRequests, recentComments, trend] =
    await Promise.all([
      db.project.count(),
      db.user.count({ where: { role: "DEVELOPER" } }),
      db.user.count({ where: { role: "REVIEWER" } }),
      db.pullRequest.count(),
      db.reviewComment.count(),
      recurringPairs({}),
      categoryCounts(COUNTED, false),
      db.pullRequest.findMany({ select: recentPullRequestSelect, orderBy: { createdAt: "desc" }, take: 5 }),
      db.reviewComment.findMany({ select: recentCommentSelect, orderBy: { createdAt: "desc" }, take: 5 }),
      monthlyTrend(COUNTED, now),
    ]);
  return {
    totals: {
      projects,
      developers,
      reviewers,
      pullRequests,
      reviewComments,
      recurringCategories: new Set(pairs.map((p) => p.category.id)).size,
    },
    mostCommonCategories: common.slice(0, 5),
    recentPullRequests,
    recentComments,
    monthlyTrend: trend,
  };
}

export type DeveloperDashboard = {
  totals: {
    pullRequests: number;
    reviewComments: number;
    openFeedback: number;
    resolvedFeedback: number;
    recurringCategories: number;
  };
  recentFeedback: RecentComment[];
  recommendations: LearningRecommendation[];
  monthlyTrend: MonthlyPoint[];
  note: string;
};

export async function getDeveloperDashboard(actor: Actor, now: Date = new Date()): Promise<DeveloperDashboard> {
  if (actor.role !== "DEVELOPER") throw forbidden("This dashboard is for developers.");
  const scope = pullRequestScope(actor); // = only my own pull requests
  const mine: Prisma.ReviewCommentWhereInput = { pullRequest: scope };
  const [pullRequests, reviewComments, openFeedback, resolvedFeedback, recentFeedback, recommendations, trend] =
    await Promise.all([
      db.pullRequest.count({ where: scope }),
      db.reviewComment.count({ where: mine }),
      db.reviewComment.count({ where: { ...mine, status: "OPEN" } }),
      db.reviewComment.count({ where: { ...mine, status: "RESOLVED" } }),
      db.reviewComment.findMany({ where: mine, select: recentCommentSelect, orderBy: { createdAt: "desc" }, take: 5 }),
      getLearningRecommendations(db, actor.id, scope),
      monthlyTrend(commentsInScope(scope), now),
    ]);
  return {
    totals: {
      pullRequests,
      reviewComments,
      openFeedback,
      resolvedFeedback,
      recurringCategories: recommendations.recommendations.length,
    },
    recentFeedback,
    recommendations: recommendations.recommendations,
    monthlyTrend: trend,
    note: IMPROVEMENT_TREND_NOTE,
  };
}

export type ReviewerDashboard = {
  totals: {
    assignedProjects: number;
    awaitingReview: number;
    commentsSubmitted: number;
    /** OPEN comments on PRs in the reviewer's projects (any reviewer). */
    openFeedback: number;
    resolvedFeedback: number;
  };
  awaitingReview: RecentPullRequest[];
  awaitingReviewDefinition: string;
  recentActivity: RecentComment[];
  mostCommonCategories: CategoryCount[];
};

export async function getReviewerDashboard(actor: Actor): Promise<ReviewerDashboard> {
  if (actor.role !== "REVIEWER") throw forbidden("This dashboard is for reviewers.");
  const scope = pullRequestScope(actor); // PRs in my projects
  const awaitingWhere: Prisma.PullRequestWhereInput = {
    AND: [scope, { status: { in: [...AWAITING_REVIEW_STATUSES] } }],
  };
  const inMyProjects: Prisma.ReviewCommentWhereInput = { pullRequest: scope };

  const [assignedProjects, awaitingCount, commentsSubmitted, openFeedback, resolvedFeedback, awaiting, recentActivity, common] =
    await Promise.all([
      db.project.count({ where: projectScope(actor) }),
      db.pullRequest.count({ where: awaitingWhere }),
      db.reviewComment.count({ where: { reviewerId: actor.id } }),
      db.reviewComment.count({ where: { ...inMyProjects, status: "OPEN" } }),
      db.reviewComment.count({ where: { ...inMyProjects, status: "RESOLVED" } }),
      // waiting longest first
      db.pullRequest.findMany({ where: awaitingWhere, select: recentPullRequestSelect, orderBy: { createdAt: "asc" }, take: 5 }),
      db.reviewComment.findMany({
        where: { reviewerId: actor.id },
        select: recentCommentSelect,
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      categoryCounts(commentsInScope(scope), false),
    ]);

  return {
    totals: { assignedProjects, awaitingReview: awaitingCount, commentsSubmitted, openFeedback, resolvedFeedback },
    awaitingReview: awaiting,
    awaitingReviewDefinition: AWAITING_REVIEW_DEFINITION,
    recentActivity,
    mostCommonCategories: common.slice(0, 5),
  };
}
