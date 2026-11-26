import type { CommentStatus, Prisma, ResourceType } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import { notFound } from "@/lib/errors";
import { assertCanViewUser, pullRequestScope, type DbClient } from "@/authorization/policies";

/**
 * Feedback analysis
 * =================
 * Recurring-feedback rules (decisions documented here and in tests):
 *
 * 1. We look at review comments on pull requests OWNED by one developer,
 *    in ONE mistake category.
 * 2. We count DISTINCT pull requests, not comments: three comments on the
 *    same PR count as 1.
 * 3. NOT_APPLICABLE comments are EXCLUDED (a reviewer agreed the feedback did
 *    not apply, so it is not evidence of anything).
 * 4. DISPUTED comments are still COUNTED (the dispute is not settled yet), but
 *    they are flagged in the result so a human can judge them.
 * 5. Feedback is "recurring" when the distinct PR count is >= RECURRING_THRESHOLD (2).
 * 6. Matching is by CATEGORY only. Two comments in the same category are not
 *    necessarily the same mistake, and we never claim they are.
 */
export const RECURRING_THRESHOLD = 2;

export const RECURRING_CRITERIA =
  "Counts review comments in the same category on pull requests owned by this developer. " +
  "Each pull request is counted once, however many comments it has. " +
  "Comments marked Not applicable are excluded; Disputed comments are counted but flagged. " +
  `Feedback in a category is marked recurring when it appears in at least ${RECURRING_THRESHOLD} different pull requests. ` +
  "Matching is by category only: comments in the same category may describe different specific issues.";

export type MatchedPullRequest = {
  id: string;
  number: number;
  title: string;
  projectId: string;
  projectName: string;
  /** Counted (non-N/A) comments in this category on this PR. */
  commentCount: number;
  disputedCommentCount: number;
};

export type RecurringFeedbackResult = {
  developerId: string;
  categoryId: string;
  categoryName: string;
  distinctPullRequestCount: number;
  totalCommentCount: number;
  disputedCommentCount: number;
  hasDisputedComments: boolean;
  isRecurring: boolean;
  threshold: typeof RECURRING_THRESHOLD;
  matchedPullRequests: MatchedPullRequest[];
  criteria: string;
};

/** The shape of one comment row needed for the analysis. */
type CountedCommentRow = {
  status: CommentStatus;
  pullRequest: {
    id: string;
    number: number;
    title: string;
    project: { id: string; name: string };
  };
};

const countedCommentSelect = {
  status: true,
  pullRequest: {
    select: {
      id: true,
      number: true,
      title: true,
      project: { select: { id: true, name: true } },
    },
  },
} as const;

/** Pure function: groups comment rows by pull request and builds the result. */
export function summarizeCategoryFeedback(
  developerId: string,
  category: { id: string; name: string },
  rows: CountedCommentRow[]
): RecurringFeedbackResult {
  const byPullRequest = new Map<string, MatchedPullRequest>();
  let disputedCommentCount = 0;

  for (const row of rows) {
    if (row.status === "NOT_APPLICABLE") continue; // rule 3 (also filtered in SQL)
    const pr = row.pullRequest;
    const entry = byPullRequest.get(pr.id) ?? {
      id: pr.id,
      number: pr.number,
      title: pr.title,
      projectId: pr.project.id,
      projectName: pr.project.name,
      commentCount: 0,
      disputedCommentCount: 0,
    };
    entry.commentCount += 1;
    if (row.status === "DISPUTED") {
      entry.disputedCommentCount += 1;
      disputedCommentCount += 1;
    }
    byPullRequest.set(pr.id, entry);
  }

  const matchedPullRequests = [...byPullRequest.values()].sort(
    (a, b) => a.projectName.localeCompare(b.projectName) || a.number - b.number
  );
  const distinctPullRequestCount = matchedPullRequests.length;

  return {
    developerId,
    categoryId: category.id,
    categoryName: category.name,
    distinctPullRequestCount,
    totalCommentCount: matchedPullRequests.reduce((sum, pr) => sum + pr.commentCount, 0),
    disputedCommentCount,
    hasDisputedComments: disputedCommentCount > 0,
    isRecurring: distinctPullRequestCount >= RECURRING_THRESHOLD,
    threshold: RECURRING_THRESHOLD,
    matchedPullRequests,
    criteria: RECURRING_CRITERIA,
  };
}

/**
 * Recurring analysis for ONE developer + ONE category.
 * Accepts a transaction client so it can run in the same transaction that
 * saved the comment (it then sees the new comment).
 */
export async function analyzeRecurringFeedback(
  client: DbClient,
  developerId: string,
  categoryId: string,
  /** Extra pull-request filter, e.g. pullRequestScope(actor) for a reviewer. */
  scope: Prisma.PullRequestWhereInput = {}
): Promise<RecurringFeedbackResult> {
  const category = await client.mistakeCategory.findUnique({
    where: { id: categoryId },
    select: { id: true, name: true },
  });
  if (!category) throw notFound("Category");

  const rows = await client.reviewComment.findMany({
    where: {
      categoryId,
      status: { not: "NOT_APPLICABLE" },
      pullRequest: developerPullRequests(developerId, scope),
    },
    select: countedCommentSelect,
  });

  return summarizeCategoryFeedback(developerId, category, rows);
}

/** "Pull requests owned by this developer AND inside the scope." */
function developerPullRequests(
  developerId: string,
  scope: Prisma.PullRequestWhereInput
): Prisma.PullRequestWhereInput {
  return { AND: [{ developerId }, scope] };
}

/** Recurring analysis for every category a developer has (counted) feedback in. */
export async function analyzeAllCategories(
  client: DbClient,
  developerId: string,
  scope: Prisma.PullRequestWhereInput = {}
): Promise<RecurringFeedbackResult[]> {
  const rows = await client.reviewComment.findMany({
    where: { status: { not: "NOT_APPLICABLE" }, pullRequest: developerPullRequests(developerId, scope) },
    select: { ...countedCommentSelect, category: { select: { id: true, name: true } } },
  });

  const byCategory = new Map<string, { category: { id: string; name: string }; rows: CountedCommentRow[] }>();
  for (const row of rows) {
    const group = byCategory.get(row.category.id) ?? { category: row.category, rows: [] };
    group.rows.push(row);
    byCategory.set(row.category.id, group);
  }

  return [...byCategory.values()]
    .map((g) => summarizeCategoryFeedback(developerId, g.category, g.rows))
    .sort(
      (a, b) =>
        b.distinctPullRequestCount - a.distinctPullRequestCount ||
        b.totalCommentCount - a.totalCommentCount ||
        a.categoryName.localeCompare(b.categoryName)
    );
}

// ---------------------------------------------------------------------------
// Improvement tracking
// ---------------------------------------------------------------------------

export type TrendPoint = {
  /** Calendar month in UTC, formatted "YYYY-MM". */
  month: string;
  distinctPullRequestCount: number;
  commentCount: number;
};

export type CategoryTrendSeries = {
  categoryId: string;
  categoryName: string;
  firstFeedbackAt: Date;
  lastFeedbackAt: Date;
  /** One point per month from the first feedback month to the current month (gaps = 0). */
  points: TrendPoint[];
};

export type ImprovementTrend = {
  developerId: string;
  series: CategoryTrendSeries[];
  note: string;
};

export const IMPROVEMENT_TREND_NOTE =
  "Counts are raw data grouped by the month each review comment was written (UTC). " +
  "Each pull request is counted once per month and category; Not applicable comments are excluded. " +
  "A month with zero feedback only means no comments in that category were recorded that month; " +
  "it is not proof that the underlying issue has gone away.";

export function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** All "YYYY-MM" keys from `from` to `to`, inclusive. */
export function monthRange(from: Date, to: Date): string[] {
  const months: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  while (cursor <= end) {
    months.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

/**
 * Category occurrences over time for one developer.
 * Returns DATA ONLY: it never decides that a problem is fixed.
 */
export async function getCategoryTrend(
  client: DbClient,
  developerId: string,
  now: Date = new Date(),
  scope: Prisma.PullRequestWhereInput = {}
): Promise<ImprovementTrend> {
  const rows = await client.reviewComment.findMany({
    where: { status: { not: "NOT_APPLICABLE" }, pullRequest: developerPullRequests(developerId, scope) },
    select: {
      createdAt: true,
      pullRequestId: true,
      category: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  type Bucket = { prs: Set<string>; comments: number };
  const byCategory = new Map<
    string,
    { name: string; first: Date; last: Date; months: Map<string, Bucket> }
  >();

  for (const row of rows) {
    const entry = byCategory.get(row.category.id) ?? {
      name: row.category.name,
      first: row.createdAt,
      last: row.createdAt,
      months: new Map<string, Bucket>(),
    };
    if (row.createdAt < entry.first) entry.first = row.createdAt;
    if (row.createdAt > entry.last) entry.last = row.createdAt;
    const key = monthKey(row.createdAt);
    const bucket = entry.months.get(key) ?? { prs: new Set<string>(), comments: 0 };
    bucket.prs.add(row.pullRequestId);
    bucket.comments += 1;
    entry.months.set(key, bucket);
    byCategory.set(row.category.id, entry);
  }

  const series: CategoryTrendSeries[] = [...byCategory.entries()]
    .map(([categoryId, entry]) => ({
      categoryId,
      categoryName: entry.name,
      firstFeedbackAt: entry.first,
      lastFeedbackAt: entry.last,
      points: monthRange(entry.first, now > entry.last ? now : entry.last).map((month) => {
        const bucket = entry.months.get(month);
        return {
          month,
          distinctPullRequestCount: bucket?.prs.size ?? 0,
          commentCount: bucket?.comments ?? 0,
        };
      }),
    }))
    .sort((a, b) => a.categoryName.localeCompare(b.categoryName));

  return { developerId, series, note: IMPROVEMENT_TREND_NOTE };
}

// ---------------------------------------------------------------------------
// Learning recommendations (simple category matching, no AI)
// ---------------------------------------------------------------------------

export type RecommendedResource = {
  id: string;
  title: string;
  description: string | null;
  url: string;
  resourceType: ResourceType;
};

export type LearningRecommendation = {
  categoryId: string;
  categoryName: string;
  distinctPullRequestCount: number;
  totalCommentCount: number;
  resources: RecommendedResource[];
};

export type LearningRecommendations = {
  developerId: string;
  recommendations: LearningRecommendation[];
  criteria: string;
};

export const RECOMMENDATION_CRITERIA =
  "Resources are suggested by category match only: for each category with recurring feedback " +
  `(at least ${RECURRING_THRESHOLD} different pull requests), every learning resource linked to that category is listed. ` +
  "Categories are ordered by how many different pull requests received feedback in them. " +
  "A category may have no resources yet.";

export async function getLearningRecommendations(
  client: DbClient,
  developerId: string,
  scope: Prisma.PullRequestWhereInput = {}
): Promise<LearningRecommendations> {
  const recurring = (await analyzeAllCategories(client, developerId, scope)).filter((r) => r.isRecurring);

  const resources = await client.learningResource.findMany({
    where: { categoryId: { in: recurring.map((r) => r.categoryId) } },
    select: { id: true, title: true, description: true, url: true, resourceType: true, categoryId: true },
    orderBy: { title: "asc" },
  });

  return {
    developerId,
    criteria: RECOMMENDATION_CRITERIA,
    recommendations: recurring.map((r) => ({
      categoryId: r.categoryId,
      categoryName: r.categoryName,
      distinctPullRequestCount: r.distinctPullRequestCount,
      totalCommentCount: r.totalCommentCount,
      resources: resources
        .filter((res) => res.categoryId === r.categoryId)
        .map((res) => ({
          id: res.id,
          title: res.title,
          description: res.description,
          url: res.url,
          resourceType: res.resourceType,
        })),
    })),
  };
}

// ---------------------------------------------------------------------------
// Authorised entry points (used by server actions and pages)
// Each one applies pullRequestScope(actor): a reviewer only ever sees counts
// from projects they are a member of.
// ---------------------------------------------------------------------------

export type DeveloperFeedbackSummary = {
  developerId: string;
  categories: RecurringFeedbackResult[];
  recurringCategoryCount: number;
  threshold: typeof RECURRING_THRESHOLD;
  criteria: string;
};

export async function getDeveloperFeedbackSummary(
  actor: Actor,
  developerId: string
): Promise<DeveloperFeedbackSummary> {
  await assertCanViewUser(db, actor, developerId);
  const categories = await analyzeAllCategories(db, developerId, pullRequestScope(actor));
  return {
    developerId,
    categories,
    recurringCategoryCount: categories.filter((c) => c.isRecurring).length,
    threshold: RECURRING_THRESHOLD,
    criteria: RECURRING_CRITERIA,
  };
}

export async function getDeveloperImprovementTrend(
  actor: Actor,
  developerId: string
): Promise<ImprovementTrend> {
  await assertCanViewUser(db, actor, developerId);
  return getCategoryTrend(db, developerId, new Date(), pullRequestScope(actor));
}

export async function getDeveloperLearningRecommendations(
  actor: Actor,
  developerId: string
): Promise<LearningRecommendations> {
  await assertCanViewUser(db, actor, developerId);
  return getLearningRecommendations(db, developerId, pullRequestScope(actor));
}
