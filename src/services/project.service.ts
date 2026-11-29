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
  type PrismaErrorMessages,
} from "@/lib/errors";
import { assertCanReadProject, isAdmin, projectScope } from "@/authorization/policies";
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
  repositoryUrl: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true, pullRequests: true } },
} satisfies Prisma.ProjectSelect;

export type ProjectSummary = Prisma.ProjectGetPayload<{ select: typeof projectSelect }>;

function assertAdmin(actor: Actor, message: string): void {
  if (!isAdmin(actor)) throw forbidden(message);
}

const UNIQUE_NAME = "A project with this name already exists.";

/**
 * Project "status" is NOT stored in the database (D2). It is DERIVED:
 * "ACTIVE" when the project has at least one PR that is still being worked on.
 */
export const ACTIVE_PR_STATUSES = ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"] as const;

export type DerivedProjectStatus = "ACTIVE" | "IDLE";

export type ProjectOverview = {
  id: string;
  name: string;
  description: string | null;
  /** GitHub repository link set by an admin; null = "Not Connected". */
  repositoryUrl: string | null;
  developerCount: number;
  pullRequestCount: number;
  /** Derived from pull request statuses, not stored. */
  status: DerivedProjectStatus;
};

const overviewSelect = {
  id: true,
  name: true,
  description: true,
  repositoryUrl: true,
  _count: {
    select: {
      members: { where: { user: { role: "DEVELOPER" } } },
      pullRequests: true,
    },
  },
  // one active PR is enough to call the project active
  pullRequests: {
    where: { status: { in: [...ACTIVE_PR_STATUSES] } },
    select: { id: true },
    take: 1,
  },
} satisfies Prisma.ProjectSelect;

function toOverview(project: Prisma.ProjectGetPayload<{ select: typeof overviewSelect }>): ProjectOverview {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    repositoryUrl: project.repositoryUrl,
    developerCount: project._count.members,
    pullRequestCount: project._count.pullRequests,
    status: project.pullRequests.length > 0 ? "ACTIVE" : "IDLE",
  };
}

/** Projects list page: admins see all, everyone else only their own projects. */
export async function listProjectOverview(actor: Actor): Promise<ProjectOverview[]> {
  const projects = await db.project.findMany({
    where: projectScope(actor),
    select: overviewSelect,
    orderBy: { name: "asc" },
  });
  return projects.map(toOverview);
}

/** One project with the same derived fields (404 for non-members). */
export async function getProjectOverview(actor: Actor, projectId: string): Promise<ProjectOverview> {
  await assertCanReadProject(db, actor, projectId);
  const project = await db.project.findUnique({ where: { id: projectId }, select: overviewSelect });
  if (!project) throw notFound("Project");
  return toOverview(project);
}

/** Admin "Add member" dropdown: developers and reviewers not yet in the project. */
export async function listMemberCandidates(
  actor: Actor,
  projectId: string
): Promise<{ id: string; name: string; role: Prisma.UserGetPayload<{ select: { role: true } }>["role"] }[]> {
  assertAdmin(actor, "Only admins can manage project members.");
  return db.user.findMany({
    where: {
      role: { in: ["DEVELOPER", "REVIEWER"] },
      projectMemberships: { none: { projectId } },
    },
    select: { id: true, name: true, role: true },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });
}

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
  await assertRepositoryAvailable(data.repositoryUrl);
  try {
    return await db.project.create({ data, select: projectSelect });
  } catch (error) {
    rethrowProjectError(error, { unique: UNIQUE_NAME });
  }
}

/**
 * Every project has its OWN repository: a URL already connected to another
 * project is refused, with a message under the URL field. The unique index on
 * Project.repositoryUrl is the real guarantee (it also covers two admins
 * saving at the same moment); this check just gives the friendlier message.
 */
async function assertRepositoryAvailable(repositoryUrl: string | null, projectId?: string): Promise<void> {
  if (!repositoryUrl) return;
  const owner = await db.project.findFirst({
    where: { repositoryUrl, ...(projectId ? { NOT: { id: projectId } } : {}) },
    select: { name: true },
  });
  if (owner) throw repositoryTaken(`This repository is already connected to the project "${owner.name}".`);
}

const REPOSITORY_TAKEN = "This repository is already connected to another project.";

function repositoryTaken(message: string): AppError {
  return new AppError("CONFLICT", message, {
    repositoryUrl: [`${message} Each project needs its own repository.`],
  });
}

/** Like rethrowPrismaError, but tells a duplicate repository apart from a duplicate name. */
function rethrowProjectError(error: unknown, messages: PrismaErrorMessages): never {
  if (isPrismaError(error, "P2002") && String(error.meta?.target ?? "").includes("repositoryUrl")) {
    throw repositoryTaken(REPOSITORY_TAKEN);
  }
  rethrowPrismaError(error, messages);
}

export async function updateProject(
  actor: Actor,
  { id, ...data }: UpdateProjectInput
): Promise<ProjectSummary> {
  assertAdmin(actor, "Only admins can edit projects.");
  await assertRepositoryAvailable(data.repositoryUrl, id);
  try {
    return await db.project.update({ where: { id }, data, select: projectSelect });
  } catch (error) {
    rethrowProjectError(error, { unique: UNIQUE_NAME, notFound: "Project was not found." });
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
