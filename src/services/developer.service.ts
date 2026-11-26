import type { Prisma, Role } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword } from "@/auth/password";
import type { Actor } from "@/types/actor";
import { forbidden, notFound, rethrowPrismaError } from "@/lib/errors";
import {
  assertCanViewUser,
  isAdmin,
  projectScope,
  pullRequestScope,
} from "@/authorization/policies";
import type { CreateUserInput, UpdateUserInput } from "@/validations/developer.schema";

/**
 * Users (developers and reviewers)
 * --------------------------------
 * - create: ADMIN only (DEVELOPER or REVIEWER role, initial password is hashed)
 * - edit name/email: ADMIN for anyone; any user for THEMSELF only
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
  { id, ...data }: UpdateUserInput
): Promise<SafeUser> {
  if (!isAdmin(actor) && actor.id !== id) {
    throw forbidden("You can only edit your own profile.");
  }
  try {
    return await db.user.update({ where: { id }, data, select: safeUserSelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: EMAIL_TAKEN, notFound: "User was not found." });
  }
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
