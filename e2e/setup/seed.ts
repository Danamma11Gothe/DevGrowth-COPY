import type { CommentStatus, PrismaClient, PullRequestStatus } from "@prisma/client";
import { hashPassword } from "../../src/auth/password";
import { assertE2eDatabase, e2ePassword } from "../support/env";
import { CATEGORIES, COMMENTS, PROJECTS, PRS, RESOURCE, USERS, type UserKey } from "../support/data";

/**
 * Small, fixed data set for the end-to-end tests (runs on an EMPTY e2e.db).
 * Every user's password comes from the E2E_PASSWORD environment variable.
 */
export async function seedE2e(db: PrismaClient): Promise<void> {
  assertE2eDatabase();
  const passwordHash = await hashPassword(e2ePassword());

  const users = {} as Record<UserKey, { id: string }>;
  for (const [key, user] of Object.entries(USERS) as [UserKey, (typeof USERS)[UserKey]][]) {
    users[key] = await db.user.create({ data: { ...user, passwordHash }, select: { id: true } });
  }

  const categories = Object.fromEntries(
    await Promise.all(
      CATEGORIES.map(async (name) => [name, await db.mistakeCategory.create({ data: { name }, select: { id: true } })] as const)
    )
  ) as Record<(typeof CATEGORIES)[number], { id: string }>;

  await db.learningResource.create({
    data: { ...RESOURCE, resourceType: "DOCUMENTATION", categoryId: categories["Null Safety"].id },
  });

  const alpha = await db.project.create({ data: { name: PROJECTS.alpha, description: "Main e2e project." } });
  const beta = await db.project.create({ data: { name: PROJECTS.beta, description: "Riley and Dana are not members." } });
  const members: [string, UserKey[]][] = [
    [alpha.id, ["reviewer", "dev", "otherDev", "roleChange", "doomed"]],
    [beta.id, ["betaReviewer", "otherDev"]],
  ];
  for (const [projectId, keys] of members) {
    for (const key of keys) await db.projectMember.create({ data: { projectId, userId: users[key].id } });
  }

  const pr = (projectId: string, number: number, developer: UserKey, title: string, status: PullRequestStatus) =>
    db.pullRequest.create({ data: { projectId, number, developerId: users[developer].id, title, status } });
  const danaOne = await pr(alpha.id, 1, "dev", PRS.danaOne, "MERGED");
  const danaTwo = await pr(alpha.id, 2, "dev", PRS.danaTwo, "IN_REVIEW");
  const omarAlpha = await pr(alpha.id, 3, "otherDev", PRS.omarAlpha, "OPEN");
  await pr(alpha.id, 4, "dev", PRS.danaThree, "OPEN");
  const omarBeta = await pr(beta.id, 1, "otherDev", PRS.omarBeta, "OPEN");

  const comment = (
    pullRequestId: string,
    reviewer: UserKey,
    category: (typeof CATEGORIES)[number],
    text: string,
    status: CommentStatus
  ) =>
    db.reviewComment.create({
      data: { pullRequestId, reviewerId: users[reviewer].id, categoryId: categories[category].id, comment: text, status },
    });
  // Dana: "Null Safety" in two different PRs -> recurring
  await comment(danaOne.id, "reviewer", "Null Safety", COMMENTS.danaResolved, "RESOLVED");
  await comment(danaOne.id, "reviewer", "Security", COMMENTS.danaDisputed, "DISPUTED");
  await comment(danaTwo.id, "reviewer", "Null Safety", COMMENTS.danaOpen, "OPEN");
  await comment(danaTwo.id, "reviewer", "Testing", COMMENTS.danaTesting, "OPEN");
  // Feedback Dana and Riley must never see
  await comment(omarAlpha.id, "reviewer", "Testing", COMMENTS.omarAlphaSecret, "OPEN");
  await comment(omarBeta.id, "betaReviewer", "Security", COMMENTS.betaSecret, "OPEN");
}
