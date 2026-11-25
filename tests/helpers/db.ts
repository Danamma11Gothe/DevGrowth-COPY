import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "@/types/actor";

/** Deletes every row, children first so foreign keys never block. */
export async function resetDb(): Promise<void> {
  await db.progressHistory.deleteMany();
  await db.reviewComment.deleteMany();
  await db.learningResource.deleteMany();
  await db.pullRequest.deleteMany();
  await db.projectMember.deleteMany();
  await db.project.deleteMany();
  await db.mistakeCategory.deleteMany();
  await db.user.deleteMany();
}

let counter = 0;
const next = () => ++counter;

/** Creates a user directly (fake hash: bcrypt is slow and not needed here). */
export async function makeUser(role: Role, name?: string): Promise<Actor> {
  const n = next();
  const user = await db.user.create({
    data: {
      name: name ?? `${role.toLowerCase()} ${n}`,
      email: `${role.toLowerCase()}${n}@test.local`,
      passwordHash: "not-a-real-hash",
      role,
    },
    select: { id: true, role: true },
  });
  return user;
}

export async function makeProject(name?: string) {
  return db.project.create({
    data: { name: name ?? `Project ${next()}` },
  });
}

export async function addMember(projectId: string, userId: string) {
  return db.projectMember.create({ data: { projectId, userId } });
}

export async function makeCategory(name?: string) {
  return db.mistakeCategory.create({
    data: { name: name ?? `Category ${next()}` },
  });
}

export async function makePullRequest(
  projectId: string,
  developerId: string,
  options: { title?: string; createdAt?: Date } = {}
) {
  const last = await db.pullRequest.findFirst({
    where: { projectId },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  return db.pullRequest.create({
    data: {
      projectId,
      developerId,
      number: (last?.number ?? 0) + 1,
      title: options.title ?? `PR ${next()}`,
      createdAt: options.createdAt,
    },
  });
}

export async function makeComment(
  pullRequestId: string,
  reviewerId: string,
  categoryId: string,
  options: {
    status?: "OPEN" | "RESOLVED" | "DISPUTED" | "NOT_APPLICABLE";
    createdAt?: Date;
  } = {}
) {
  return db.reviewComment.create({
    data: {
      pullRequestId,
      reviewerId,
      categoryId,
      comment: `Comment ${next()}`,
      status: options.status,
      createdAt: options.createdAt,
    },
  });
}

/**
 * A ready-made world used by many tests:
 * one project with an admin, a reviewer and two developers as members,
 * plus an outsider reviewer/developer who are NOT members.
 */
export async function makeWorld() {
  const admin = await makeUser("ADMIN");
  const reviewer = await makeUser("REVIEWER");
  const dev = await makeUser("DEVELOPER");
  const otherDev = await makeUser("DEVELOPER");
  const outsiderReviewer = await makeUser("REVIEWER");
  const outsiderDev = await makeUser("DEVELOPER");
  const project = await makeProject();
  await addMember(project.id, reviewer.id);
  await addMember(project.id, dev.id);
  await addMember(project.id, otherDev.id);
  const category = await makeCategory();
  return { admin, reviewer, dev, otherDev, outsiderReviewer, outsiderDev, project, category };
}
