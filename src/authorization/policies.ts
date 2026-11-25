import type { Prisma } from "@prisma/client";
import type { Actor } from "@/types/actor";
import { forbidden, notFound } from "@/lib/errors";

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

/** ADMIN: any project. Everyone else: only projects they are a member of. */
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
    throw forbidden("You are not a member of this project.");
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
  throw forbidden("You can only view your own profile and feedback.");
}
