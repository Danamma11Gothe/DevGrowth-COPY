import type { Prisma, Role } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword } from "@/auth/password";
import type { Actor } from "@/types/actor";
import { AppError, forbidden, notFound, rethrowPrismaError } from "@/lib/errors";
import { isCurrentPassword } from "@/services/account.service";
import {
  assertCanViewUser,
  isAdmin,
  projectScope,
  pullRequestScope,
} from "@/authorization/policies";
import type { CreateUserInput, UpdateUserInput } from "@/validations/developer.schema";
import { RECURRING_THRESHOLD } from "@/services/feedback-analysis.service";

/**
 * Users (developers and reviewers)
 * --------------------------------
 * - create: ADMIN only (DEVELOPER or REVIEWER role, initial password is hashed)
 * - edit name/email: ADMIN for anyone; any user for THEMSELF only
 *   (changing your own email requires your current password)
 * - view profile: ADMIN, the user themself, or a REVIEWER sharing a project
 *   (a reviewer only sees projects, PRs and feedback from THEIR projects;
 *   anyone else gets "not found")
 * - list users: ADMIN only
 *
 * passwordHash is never selected, so it can never leave this file.
 */

const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export type SafeUser = Prisma.UserGetPayload<{ select: typeof safeUserSelect }>;

const EMAIL_TAKEN = "A user with this email already exists.";

export async function createUser(actor: Actor, data: CreateUserInput): Promise<SafeUser> {
  if (!isAdmin(actor)) throw forbidden("Only admins can create users.");
  const { password, ...rest } = data;
  try {
    return await db.user.create({
      data: { ...rest, passwordHash: await hashPassword(password) },
      select: safeUserSelect,
    });
  } catch (error) {
    rethrowPrismaError(error, { unique: EMAIL_TAKEN });
  }
}

export async function updateUser(
  actor: Actor,
  { id, currentPassword, ...data }: UpdateUserInput
): Promise<SafeUser> {
  if (!isAdmin(actor) && actor.id !== id) {
    throw forbidden("You can only edit your own profile.");
  }

  // Changing YOUR OWN email (your login name) requires your current password.
  // Name-only edits, and admins editing other users, do not.
  if (actor.id === id) {
    const current = await db.user.findUnique({ where: { id }, select: { email: true } });
    if (!current) throw notFound("User");
    if (current.email !== data.email && !(await isCurrentPassword(id, currentPassword))) {
      const message = currentPassword
        ? "Your current password is incorrect."
        : "Enter your current password to change your email.";
      throw new AppError("BAD_REQUEST", message, { currentPassword: [message] });
    }
  }

  try {
    return await db.user.update({ where: { id }, data, select: safeUserSelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: EMAIL_TAKEN, notFound: "User was not found." });
  }
}

export type RecurringCategoryBadge = {
  categoryId: string;
  categoryName: string;
  distinctPullRequestCount: number;
};

export type DeveloperOverview = {
  id: string;
  name: string;
  email: string;
  pullRequestCount: number;
  reviewCommentCount: number;
  /** Categories with feedback in >= RECURRING_THRESHOLD different PRs (N/A excluded). */
  recurringCategories: RecurringCategoryBadge[];
};

/**
 * Developers list.
 * ADMIN: every developer. REVIEWER: developers in the reviewer's projects, and
 * all counts only include PRs from those projects. DEVELOPER: not allowed.
 * Uses three queries in total (not one per developer).
 */
export async function listDevelopersOverview(actor: Actor): Promise<DeveloperOverview[]> {
  if (actor.role === "DEVELOPER") throw forbidden("Developers cannot list other developers.");

  const developers = await db.user.findMany({
    where: {
      role: "DEVELOPER",
      ...(isAdmin(actor) ? {} : { projectMemberships: { some: { project: projectScope(actor) } } }),
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
  const ids = developers.map((d) => d.id);
  const inScope: Prisma.PullRequestWhereInput = { AND: [pullRequestScope(actor), { developerId: { in: ids } }] };

  const [prCounts, comments] = await Promise.all([
    db.pullRequest.groupBy({ by: ["developerId"], where: inScope, _count: { _all: true } }),
    db.reviewComment.findMany({
      where: { pullRequest: inScope },
      select: {
        status: true,
        pullRequestId: true,
        category: { select: { id: true, name: true } },
        pullRequest: { select: { developerId: true } },
      },
    }),
  ]);

  const prCountBy = new Map(prCounts.map((row) => [row.developerId, row._count._all]));
  const commentCountBy = new Map<string, number>();
  // developerId -> categoryId -> { name, set of PR ids }
  const categoriesBy = new Map<string, Map<string, { name: string; prs: Set<string> }>>();

  for (const c of comments) {
    const devId = c.pullRequest.developerId;
    commentCountBy.set(devId, (commentCountBy.get(devId) ?? 0) + 1);
    if (c.status === "NOT_APPLICABLE") continue; // same rule as recurring detection
    const byCategory = categoriesBy.get(devId) ?? new Map();
    const entry = byCategory.get(c.category.id) ?? { name: c.category.name, prs: new Set<string>() };
    entry.prs.add(c.pullRequestId);
    byCategory.set(c.category.id, entry);
    categoriesBy.set(devId, byCategory);
  }

  return developers.map((d) => ({
    ...d,
    pullRequestCount: prCountBy.get(d.id) ?? 0,
    reviewCommentCount: commentCountBy.get(d.id) ?? 0,
    recurringCategories: [...(categoriesBy.get(d.id)?.entries() ?? [])]
      .filter(([, v]) => v.prs.size >= RECURRING_THRESHOLD)
      .map(([categoryId, v]) => ({ categoryId, categoryName: v.name, distinctPullRequestCount: v.prs.size }))
      .sort((a, b) => b.distinctPullRequestCount - a.distinctPullRequestCount || a.categoryName.localeCompare(b.categoryName)),
  }));
}

export type ReviewerOverview = {
  id: string;
  name: string;
  email: string;
  projects: { id: string; name: string }[];
  commentsWritten: number;
};

/** Admin "Reviewers" page. */
export async function listReviewersOverview(actor: Actor): Promise<ReviewerOverview[]> {
  if (!isAdmin(actor)) throw forbidden("Only admins can list reviewers.");
  const reviewers = await db.user.findMany({
    where: { role: "REVIEWER" },
    select: {
      id: true,
      name: true,
      email: true,
      projectMemberships: {
        select: { project: { select: { id: true, name: true } } },
        orderBy: { project: { name: "asc" } },
      },
      _count: { select: { reviewComments: true } },
    },
    orderBy: { name: "asc" },
  });
  return reviewers.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    projects: r.projectMemberships.map((m) => m.project),
    commentsWritten: r._count.reviewComments,
  }));
}

export async function listUsers(actor: Actor, role?: Role): Promise<SafeUser[]> {
  if (!isAdmin(actor)) throw forbidden("Only admins can list users.");
  return db.user.findMany({
    where: role ? { role } : {},
    select: safeUserSelect,
    orderBy: { name: "asc" },
  });
}

const feedbackSelect = {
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
    },
  },
} satisfies Prisma.ReviewCommentSelect;

export type FeedbackHistoryItem = Prisma.ReviewCommentGetPayload<{
  select: typeof feedbackSelect;
}>;

export type OwnProfile = {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: Date;
  /** Projects you are a member of, by name. */
  projects: { id: string; name: string }[];
  /** Developers only (null for other roles). */
  pullRequestCount: number | null;
  /** Reviewers only: review comments you wrote (null for other roles). */
  commentsSubmitted: number | null;
};

/**
 * The signed-in user's OWN profile page: plain profile facts only, no
 * analytics. There is no user id parameter, so it can only ever return the
 * caller's own data. passwordHash is never selected.
 */
export async function getOwnProfile(actor: Actor): Promise<OwnProfile> {
  const user = await db.user.findUnique({
    where: { id: actor.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      projectMemberships: {
        select: { project: { select: { id: true, name: true } } },
        orderBy: { project: { name: "asc" } },
      },
      _count: { select: { pullRequests: true, reviewComments: true } },
    },
  });
  if (!user) throw notFound("User");

  const { projectMemberships, _count, ...details } = user;
  return {
    ...details,
    projects: projectMemberships.map((m) => m.project),
    pullRequestCount: user.role === "DEVELOPER" ? _count.pullRequests : null,
    commentsSubmitted: user.role === "REVIEWER" ? _count.reviewComments : null,
  };
}

export type UserProfile = SafeUser & {
  projects: { id: string; name: string }[];
  pullRequestCount: number;
  /** Review comments on this user's pull requests, newest first. */
  feedbackHistory: FeedbackHistoryItem[];
};

export async function getUserProfile(actor: Actor, userId: string): Promise<UserProfile> {
  await assertCanViewUser(db, actor, userId);

  // A reviewer only sees what happened in projects they are a member of.
  const prScope = pullRequestScope(actor);

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      ...safeUserSelect,
      projectMemberships: {
        where: { project: projectScope(actor) },
        select: { project: { select: { id: true, name: true } } },
        orderBy: { project: { name: "asc" } },
      },
      _count: { select: { pullRequests: { where: prScope } } },
    },
  });
  if (!user) throw notFound("User");

  const feedbackHistory = await db.reviewComment.findMany({
    where: { pullRequest: { AND: [{ developerId: userId }, prScope] } },
    select: feedbackSelect,
    orderBy: { createdAt: "desc" },
  });

  const { projectMemberships, _count, ...safeUser } = user;
  return {
    ...safeUser,
    projects: projectMemberships.map((m) => m.project),
    pullRequestCount: _count.pullRequests,
    feedbackHistory,
  };
}
