import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import {
  badRequest,
  forbidden,
  isPrismaError,
  notFound,
  rethrowPrismaError,
} from "@/lib/errors";
import {
  canReadPullRequest,
  isAdmin,
  isProjectMember,
  pullRequestScope,
  type DbClient,
} from "@/authorization/policies";
import type {
  CreatePullRequestInput,
  UpdatePullRequestInput,
  UpdatePullRequestStatusInput,
} from "@/validations/pull-request.schema";

/**
 * Pull requests
 * -------------
 * create:        ADMIN (for any developer) or DEVELOPER (only for themself).
 *                The developer must have role DEVELOPER and be a project member.
 * edit:          ADMIN or the PR's developer (title, description, status).
 * change status: ADMIN, the PR's developer, or a REVIEWER who is a project member.
 * read:          ADMIN, the PR's developer, or a REVIEWER who is a project member.
 *                Anyone else gets "not found" (404), never "forbidden".
 * delete:        ADMIN only (comments cascade; progress history keeps rows with pullRequestId = null).
 */

const pullRequestSelect = {
  id: true,
  number: true,
  title: true,
  description: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  project: { select: { id: true, name: true } },
  developer: { select: { id: true, name: true, email: true } },
  _count: { select: { reviewComments: true } },
} satisfies Prisma.PullRequestSelect;

export type PullRequestSummary = Prisma.PullRequestGetPayload<{
  select: typeof pullRequestSelect;
}>;

const pullRequestDetailsSelect = {
  ...pullRequestSelect,
  reviewComments: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      comment: true,
      severity: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      category: { select: { id: true, name: true } },
      reviewer: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.PullRequestSelect;

export type PullRequestDetails = Prisma.PullRequestGetPayload<{
  select: typeof pullRequestDetailsSelect;
}>;

type PullRequestAccess = "read" | "edit" | "status";

/** Loads the PR's owner/project and checks the actor may perform `access`. */
async function assertPullRequestAccess(
  client: DbClient,
  actor: Actor,
  pullRequestId: string,
  access: PullRequestAccess
): Promise<{ projectId: string; developerId: string }> {
  const pr = await client.pullRequest.findUnique({
    where: { id: pullRequestId },
    select: { projectId: true, developerId: true },
  });
  if (!pr) throw notFound("Pull request");

  // Cannot see it at all -> 404 (never confirm that it exists).
  if (!(await canReadPullRequest(client, actor, pr))) throw notFound("Pull request");
  if (access === "read") return pr;

  // Can see it: admins and the owner may edit; project reviewers may change status.
  if (isAdmin(actor)) return pr;
  if (actor.role === "DEVELOPER" && actor.id === pr.developerId) return pr;
  if (access === "status" && actor.role === "REVIEWER") return pr; // canRead => member
  throw forbidden("You cannot change this pull request.");
}

/** Next PR number for a project = highest existing number + 1. */
async function nextPullRequestNumber(tx: DbClient, projectId: string): Promise<number> {
  const result = await tx.pullRequest.aggregate({
    where: { projectId },
    _max: { number: true },
  });
  return (result._max.number ?? 0) + 1;
}

const MAX_NUMBER_ATTEMPTS = 3;

export async function createPullRequest(
  actor: Actor,
  data: CreatePullRequestInput
): Promise<PullRequestSummary> {
  // Never trust the developerId from the client: a developer may only create their own PRs.
  if (actor.role === "REVIEWER") throw forbidden("Reviewers cannot create pull requests.");
  if (actor.role === "DEVELOPER" && data.developerId !== actor.id) {
    throw forbidden("You can only create pull requests for yourself.");
  }

  const [project, developer] = await Promise.all([
    db.project.findUnique({ where: { id: data.projectId }, select: { id: true } }),
    db.user.findUnique({ where: { id: data.developerId }, select: { role: true } }),
  ]);
  if (!project) throw notFound("Project");
  if (!developer) throw notFound("Developer");
  if (developer.role !== "DEVELOPER") {
    throw badRequest("Pull requests can only be assigned to users with the Developer role.");
  }
  if (!(await isProjectMember(db, data.projectId, data.developerId))) {
    throw badRequest("The developer must be a member of this project.");
  }

  // Two PRs created at the same moment could compute the same number.
  // The @@unique([projectId, number]) constraint rejects the second one (P2002),
  // so we simply retry with a fresh number.
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const number = await nextPullRequestNumber(tx, data.projectId);
        return tx.pullRequest.create({
          data: { ...data, number },
          select: pullRequestSelect,
        });
      });
    } catch (error) {
      if (isPrismaError(error, "P2002") && attempt < MAX_NUMBER_ATTEMPTS) continue;
      rethrowPrismaError(error, {
        unique: "Could not assign a pull request number. Please try again.",
      });
    }
  }
}

export async function updatePullRequest(
  actor: Actor,
  { id, ...data }: UpdatePullRequestInput
): Promise<PullRequestSummary> {
  await assertPullRequestAccess(db, actor, id, "edit");
  try {
    return await db.pullRequest.update({ where: { id }, data, select: pullRequestSelect });
  } catch (error) {
    rethrowPrismaError(error, { notFound: "Pull request was not found." });
  }
}

export async function updatePullRequestStatus(
  actor: Actor,
  { id, status }: UpdatePullRequestStatusInput
): Promise<PullRequestSummary> {
  await assertPullRequestAccess(db, actor, id, "status");
  try {
    return await db.pullRequest.update({
      where: { id },
      data: { status },
      select: pullRequestSelect,
    });
  } catch (error) {
    rethrowPrismaError(error, { notFound: "Pull request was not found." });
  }
}

export async function getPullRequestDetails(
  actor: Actor,
  id: string
): Promise<PullRequestDetails> {
  await assertPullRequestAccess(db, actor, id, "read");
  const pr = await db.pullRequest.findUnique({
    where: { id },
    select: pullRequestDetailsSelect,
  });
  if (!pr) throw notFound("Pull request");
  return pr;
}

export async function listPullRequests(
  actor: Actor,
  filter: { projectId?: string } = {}
): Promise<PullRequestSummary[]> {
  return db.pullRequest.findMany({
    where: {
      AND: [pullRequestScope(actor), filter.projectId ? { projectId: filter.projectId } : {}],
    },
    select: pullRequestSelect,
    orderBy: [{ project: { name: "asc" } }, { number: "desc" }],
  });
}

export type PullRequestFormOptions = {
  id: string;
  name: string;
  developers: { id: string; name: string }[];
}[];

/**
 * Options for the "New pull request" form.
 * ADMIN: every project, each with its developer members.
 * DEVELOPER: only their own projects, and only themself as developer.
 */
export async function listPullRequestFormOptions(actor: Actor): Promise<PullRequestFormOptions> {
  if (actor.role === "REVIEWER") throw forbidden("Reviewers cannot create pull requests.");
  const projects = await db.project.findMany({
    where: isAdmin(actor) ? {} : { members: { some: { userId: actor.id } } },
    select: {
      id: true,
      name: true,
      members: {
        where: isAdmin(actor) ? { user: { role: "DEVELOPER" } } : { userId: actor.id },
        select: { user: { select: { id: true, name: true } } },
        orderBy: { user: { name: "asc" } },
      },
    },
    orderBy: { name: "asc" },
  });
  return projects.map((p) => ({ id: p.id, name: p.name, developers: p.members.map((m) => m.user) }));
}

export async function deletePullRequest(actor: Actor, id: string): Promise<{ id: string }> {
  if (!isAdmin(actor)) throw forbidden("Only admins can delete pull requests.");
  try {
    await db.pullRequest.delete({ where: { id } });
  } catch (error) {
    rethrowPrismaError(error, { notFound: "Pull request was not found." });
  }
  return { id };
}
