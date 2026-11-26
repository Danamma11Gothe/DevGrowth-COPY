import type { Prisma } from "@prisma/client";
import type { Actor } from "@/types/actor";
import { notFound } from "@/lib/errors";

/**
 * Ownership / membership checks used by the services.
 *
 * `requireUser` / `requireRole` (guards.ts) answer "who are you and what is
 * your role?". These policies answer "may YOU touch THIS record?".
 *
 * `DbClient` accepts both the normal client and a transaction client, so the
 * checks can run inside `db.$transaction(async (tx) => ...)`.
 */
export type DbClient = Prisma.TransactionClient;

export function isAdmin(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

export async function isProjectMember(
  client: DbClient,
  projectId: string,
  userId: string
): Promise<boolean> {
  const membership = await client.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { id: true },
  });
  return membership !== null;
}

// ---------------------------------------------------------------------------
// Scopes: reusable Prisma filters that limit what each role can SEE.
// Add them (with AND) to every query on pull requests / review comments.
// ---------------------------------------------------------------------------

/**
 * Pull requests the actor may see:
 *   ADMIN     -> all
 *   DEVELOPER -> only their own pull requests
 *   REVIEWER  -> pull requests in projects they are a member of
 */
export function pullRequestScope(actor: Actor): Prisma.PullRequestWhereInput {
  if (isAdmin(actor)) return {};
  if (actor.role === "DEVELOPER") return { developerId: actor.id };
  return { project: { members: { some: { userId: actor.id } } } };
}

/** Projects the actor may see: ADMIN all, everyone else only their memberships. */
export function projectScope(actor: Actor): Prisma.ProjectWhereInput {
  if (isAdmin(actor)) return {};
  return { members: { some: { userId: actor.id } } };
}

/** Same rule as pullRequestScope, for one already-loaded pull request. */
export async function canReadPullRequest(
  client: DbClient,
  actor: Actor,
  pr: { projectId: string; developerId: string }
): Promise<boolean> {
  if (isAdmin(actor)) return true;
  if (actor.role === "DEVELOPER") return pr.developerId === actor.id;
  return isProjectMember(client, pr.projectId, actor.id);
}

/**
 * ADMIN: any project. Everyone else: only projects they are a member of.
 * Non-members get "not found" (404), so the page never confirms the project exists.
 */
export async function assertCanReadProject(
  client: DbClient,
  actor: Actor,
  projectId: string
): Promise<void> {
  const project = await client.project.findUnique({
    where: { id: projectId },
    select: { id: true },
  });
  if (!project) throw notFound("Project");
  if (isAdmin(actor)) return;
  if (!(await isProjectMember(client, projectId, actor.id))) {
    throw notFound("Project");
  }
}

/** True when the two users are members of at least one common project. */
export async function sharesProject(
  client: DbClient,
  userA: string,
  userB: string
): Promise<boolean> {
  const shared = await client.projectMember.findFirst({
    where: {
      userId: userA,
      project: { members: { some: { userId: userB } } },
    },
    select: { id: true },
  });
  return shared !== null;
}

/**
 * Who may view a user's profile / feedback?
 * - ADMIN: anyone
 * - the user themself
 * - a REVIEWER who shares at least one project with that user
 *   (what they then see is limited by pullRequestScope: only shared projects)
 * Anyone else gets "not found", so it never confirms the user exists.
 */
export async function assertCanViewUser(
  client: DbClient,
  actor: Actor,
  userId: string
): Promise<void> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) throw notFound("User");
  if (isAdmin(actor) || actor.id === userId) return;
  if (actor.role === "REVIEWER" && (await sharesProject(client, actor.id, userId))) {
    return;
  }
  throw notFound("User");
}
