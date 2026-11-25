import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";
import { badRequest, conflict, forbidden, notFound, rethrowPrismaError } from "@/lib/errors";
import { assertCanReadProject, isAdmin } from "@/authorization/policies";
import type {
  CreateProjectInput,
  ProjectMemberInput,
  UpdateProjectInput,
} from "@/validations/project.schema";

/**
 * Projects
 * --------
 * ADMIN: create, edit, delete, manage members, read everything.
 * REVIEWER / DEVELOPER: read only the projects they are a member of.
 */

/** Fields a user may see about another user. passwordHash is never selected. */
export const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
} satisfies Prisma.UserSelect;

const projectSelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true, pullRequests: true } },
} satisfies Prisma.ProjectSelect;

export type ProjectSummary = Prisma.ProjectGetPayload<{ select: typeof projectSelect }>;

function assertAdmin(actor: Actor, message: string): void {
  if (!isAdmin(actor)) throw forbidden(message);
}

const UNIQUE_NAME = "A project with this name already exists.";

export async function listProjects(actor: Actor): Promise<ProjectSummary[]> {
  return db.project.findMany({
    where: isAdmin(actor) ? {} : { members: { some: { userId: actor.id } } },
    select: projectSelect,
    orderBy: { name: "asc" },
  });
}

export async function getProjectDetails(
  actor: Actor,
  projectId: string
): Promise<ProjectSummary> {
  await assertCanReadProject(db, actor, projectId);
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: projectSelect,
  });
  if (!project) throw notFound("Project");
  return project;
}

export async function createProject(
  actor: Actor,
  data: CreateProjectInput
): Promise<ProjectSummary> {
  assertAdmin(actor, "Only admins can create projects.");
  try {
    return await db.project.create({ data, select: projectSelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: UNIQUE_NAME });
  }
}

export async function updateProject(
  actor: Actor,
  { id, ...data }: UpdateProjectInput
): Promise<ProjectSummary> {
  assertAdmin(actor, "Only admins can edit projects.");
  try {
    return await db.project.update({ where: { id }, data, select: projectSelect });
  } catch (error) {
    rethrowPrismaError(error, { unique: UNIQUE_NAME, notFound: "Project was not found." });
  }
}

/**
 * "Safe" delete: the schema would CASCADE-delete every pull request and
 * review comment of the project, silently wiping feedback history.
 * So we refuse while the project still has pull requests.
 * (Memberships are deleted automatically by the Cascade rule.)
 */
export async function deleteProject(
  actor: Actor,
  projectId: string
): Promise<{ id: string }> {
  assertAdmin(actor, "Only admins can delete projects.");
  return db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: { _count: { select: { pullRequests: true } } },
    });
    if (!project) throw notFound("Project");
    if (project._count.pullRequests > 0) {
      throw conflict(
        `This project still has ${project._count.pullRequests} pull request(s). Delete or move them before deleting the project.`
      );
    }
    await tx.project.delete({ where: { id: projectId } });
    return { id: projectId };
  });
}

export async function addProjectMember(
  actor: Actor,
  { projectId, userId }: ProjectMemberInput
): Promise<{ projectId: string; userId: string }> {
  assertAdmin(actor, "Only admins can manage project members.");

  const [project, user] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { id: true } }),
    db.user.findUnique({ where: { id: userId }, select: { role: true } }),
  ]);
  if (!project) throw notFound("Project");
  if (!user) throw notFound("User");
  if (user.role === "ADMIN") {
    throw badRequest("Admins already have access to every project.");
  }

  try {
    await db.projectMember.create({ data: { projectId, userId } });
  } catch (error) {
    rethrowPrismaError(error, { unique: "This user is already a member of the project." });
  }
  return { projectId, userId };
}

/**
 * Removing a member keeps their existing pull requests (history is not lost);
 * they simply can no longer open new PRs / review in this project.
 */
export async function removeProjectMember(
  actor: Actor,
  { projectId, userId }: ProjectMemberInput
): Promise<{ projectId: string; userId: string }> {
  assertAdmin(actor, "Only admins can manage project members.");
  try {
    await db.projectMember.delete({
      where: { projectId_userId: { projectId, userId } },
    });
  } catch (error) {
    rethrowPrismaError(error, { notFound: "This user is not a member of the project." });
  }
  return { projectId, userId };
}

export type ProjectMemberRow = {
  userId: string;
  name: string;
  email: string;
  role: Prisma.UserGetPayload<{ select: { role: true } }>["role"];
  joinedAt: Date;
  pullRequestCount: number;
};

/** Members of a project, each with the number of PRs they own IN THIS project. */
export async function listProjectMembers(
  actor: Actor,
  projectId: string
): Promise<ProjectMemberRow[]> {
  await assertCanReadProject(db, actor, projectId);

  const members = await db.projectMember.findMany({
    where: { projectId },
    orderBy: { user: { name: "asc" } },
    select: {
      createdAt: true,
      user: {
        select: {
          ...publicUserSelect,
          // Filtered relation count: only PRs in this project.
          _count: { select: { pullRequests: { where: { projectId } } } },
        },
      },
    },
  });

  return members.map(({ createdAt, user }) => ({
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    joinedAt: createdAt,
    pullRequestCount: user._count.pullRequests,
  }));
}
