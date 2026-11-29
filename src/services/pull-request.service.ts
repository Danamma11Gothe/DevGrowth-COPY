import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import {
  AppError,
  badRequest,
  conflict,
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
import {
  getGithubSkipReason,
  GITHUB_SKIP_REASONS,
  syncPullRequestToGithub,
  type GithubSyncOutcome,
} from "@/services/github-sync.service";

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
 * GitHub retry:  ADMIN or the PR's developer (see github-sync.service.ts).
 */

const pullRequestSelect = {
  id: true,
  number: true,
  title: true,
  description: true,
  status: true,
  // null on pull requests created before branches were recorded
  sourceBranch: true,
  targetBranch: true,
  createdAt: true,
  updatedAt: true,
  reviewer: { select: { id: true, name: true } },
  // The repository always comes from the PR's own project (never stored on the PR).
  project: { select: { id: true, name: true, repositoryUrl: true } },
  developer: { select: { id: true, name: true, email: true } },
  _count: { select: { reviewComments: true } },
} satisfies Prisma.PullRequestSelect;

export type PullRequestSummary = Prisma.PullRequestGetPayload<{
  select: typeof pullRequestSelect;
}>;

const pullRequestDetailsSelect = {
  ...pullRequestSelect,
  // GitHub copy of this PR (shown on the detail page only).
  githubPrNumber: true,
  githubUrl: true,
  githubSyncStatus: true,
  githubSyncError: true,
  githubSyncedAt: true,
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

const INELIGIBLE_REVIEWER = "Choose a reviewer who is assigned to this project.";

/**
 * The assigned reviewer must be a REVIEWER who is a member of the PR's project
 * (the same rule that lets reviewers see a project's PRs). Never trust the
 * reviewerId from the browser: a crafted request could name anyone.
 */
async function assertEligibleReviewer(projectId: string, reviewerId: string): Promise<void> {
  const membership = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: reviewerId } },
    select: { user: { select: { role: true } } },
  });
  if (membership?.user.role !== "REVIEWER") {
    throw new AppError("BAD_REQUEST", INELIGIBLE_REVIEWER, { reviewerId: [INELIGIBLE_REVIEWER] });
  }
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
  if (data.reviewerId) await assertEligibleReviewer(data.projectId, data.reviewerId);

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

export type CreatedPullRequest = PullRequestSummary & { github: GithubSyncOutcome };

/**
 * Creates the DevGrowth PR (unchanged transaction above), THEN tries to open it
 * on GitHub. The GitHub step never throws, so a GitHub problem can never undo
 * or fail the DevGrowth PR; its outcome is returned for the UI.
 */
export async function createPullRequestWithGithubSync(
  actor: Actor,
  data: CreatePullRequestInput
): Promise<CreatedPullRequest> {
  const pullRequest = await createPullRequest(actor, data);
  const github = await syncPullRequestToGithub(pullRequest.id);
  return { ...pullRequest, github };
}

/**
 * Retry opening a PR on GitHub: ADMIN or the PR's own developer (same check as
 * editing), only while it is not on GitHub yet and not MERGED/CLOSED.
 */
export async function retryGithubSync(actor: Actor, id: string): Promise<GithubSyncOutcome> {
  await assertPullRequestAccess(db, actor, id, "edit");
  const pr = await db.pullRequest.findUnique({
    where: { id },
    select: {
      status: true,
      githubPrNumber: true,
      githubSyncStatus: true,
      sourceBranch: true,
      targetBranch: true,
      project: { select: { repositoryUrl: true } },
    },
  });
  if (!pr) throw notFound("Pull request");
  const reason = getGithubSkipReason(pr);
  if (reason === GITHUB_SKIP_REASONS.alreadySynced) {
    throw conflict(pr.githubPrNumber ? `This pull request is already on GitHub as #${pr.githubPrNumber}.` : reason);
  }
  if (reason) throw badRequest(reason);
  return syncPullRequestToGithub(id);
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
  /** The project's own repository, shown read-only when it is selected. */
  repositoryUrl: string | null;
  developers: { id: string; name: string }[];
  /** Reviewers assigned to this project: the only ones that may be chosen. */
  reviewers: { id: string; name: string }[];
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
      repositoryUrl: true,
      // Developers: admins pick any developer member; a developer only themself.
      // Reviewers: every reviewer member (the only ones that may be assigned).
      members: {
        where: isAdmin(actor)
          ? { user: { role: { in: ["DEVELOPER", "REVIEWER"] } } }
          : { OR: [{ userId: actor.id }, { user: { role: "REVIEWER" } }] },
        select: { user: { select: { id: true, name: true, role: true } } },
        orderBy: { user: { name: "asc" } },
      },
    },
    orderBy: { name: "asc" },
  });
  const pick = (members: (typeof projects)[number]["members"], role: "DEVELOPER" | "REVIEWER") =>
    members.filter((m) => m.user.role === role).map(({ user }) => ({ id: user.id, name: user.name }));
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    repositoryUrl: p.repositoryUrl,
    developers: pick(p.members, "DEVELOPER"),
    reviewers: pick(p.members, "REVIEWER"),
  }));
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
