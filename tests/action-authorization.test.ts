import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));
import { setActor } from "./helpers/mock-guards";
import { db } from "@/lib/db";
import { addMember, makeCategory, makeComment, makePullRequest, makeWorld, resetDb } from "./helpers/db";

/**
 * "Unauthorized server actions are rejected when called as the wrong role."
 *
 * Server actions are public HTTP endpoints: anyone can call them with any
 * input, whatever the UI shows. So this file calls EVERY exported action
 * directly, as every role it does not allow, and checks that it is refused
 * before touching the database.
 *
 * The allowed roles are read from each action's own requireRole([...]) call,
 * so a new action is covered automatically.
 */
const ACTIONS_DIR = path.resolve(__dirname, "..", "src", "actions");
const ROLES: Role[] = ["ADMIN", "DEVELOPER", "REVIEWER"];
type AnyAction = (input?: unknown) => Promise<unknown>;

const actionFiles = readdirSync(ACTIONS_DIR).filter((f) => f.endsWith(".actions.ts") && f !== "auth.actions.ts");

const declared = actionFiles.flatMap((file) => {
  const source = readFileSync(path.join(ACTIONS_DIR, file), "utf8");
  return source
    .split(/(?=export async function )/)
    .filter((part) => part.startsWith("export async function "))
    .map((part) => {
      const name = part.match(/export async function (\w+)/)![1]!;
      const roles = part.match(/requireRole\(\[([^\]]*)\]\)/)?.[1];
      const allowed = roles ? (roles.match(/[A-Z]+/g) as Role[]) : ROLES; // requireUser: any role
      return { file, name, allowed };
    });
});

async function load(file: string, name: string): Promise<AnyAction> {
  const mod = (await import(`@/actions/${file.replace(/\.ts$/, "")}`)) as Record<string, AnyAction>;
  const fn = mod[name];
  if (typeof fn !== "function") throw new Error(`${file}: ${name} is not exported`);
  return fn;
}

async function rowCounts() {
  const [users, projects, members, prs, comments, categories, resources] = await Promise.all([
    db.user.count(),
    db.project.count(),
    db.projectMember.count(),
    db.pullRequest.count(),
    db.reviewComment.count(),
    db.mistakeCategory.count(),
    db.learningResource.count(),
  ]);
  return { users, projects, members, prs, comments, categories, resources };
}

let world: Awaited<ReturnType<typeof makeWorld>>;

beforeEach(async () => {
  await resetDb();
  world = await makeWorld();
  setActor(null);
});

describe("every server action is guarded", () => {
  it("finds the actions", () => {
    expect(declared.length).toBeGreaterThan(30);
  });

  it.each(declared.map((a) => [`${a.file}: ${a.name}`, a] as const))(
    "%s refuses a caller with no session",
    async (_label, action) => {
      const fn = await load(action.file, action.name);
      await expect(fn({})).rejects.toThrow("NEXT_REDIRECT:/login");
    }
  );

  const wrongRoleCases = declared.flatMap((a) =>
    ROLES.filter((role) => !a.allowed.includes(role)).map((role) => [`${a.name} as ${role}`, a, role] as const)
  );

  it("there are wrong-role cases to check", () => {
    expect(wrongRoleCases.length).toBeGreaterThan(20);
  });

  it.each(wrongRoleCases)("%s is rejected and changes nothing", async (_label, action, role) => {
    const actor = { ADMIN: world.admin, DEVELOPER: world.dev, REVIEWER: world.reviewer }[role];
    setActor(actor);
    const before = await rowCounts();
    const fn = await load(action.file, action.name);
    // Realistic-looking input: the guard must refuse before reading it.
    const input = {
      name: "Hacked",
      email: "hacked@test.local",
      password: "hacked-password",
      role: "ADMIN",
      userId: world.otherDev.id,
      id: world.project.id,
      projectId: world.project.id,
      developerId: world.dev.id,
      title: "Hacked",
      url: "https://evil.example",
      categoryId: world.category.id,
      comment: "Hacked",
      resourceType: "ARTICLE",
    };
    await expect(fn(input)).rejects.toThrow(/NEXT_REDIRECT:\/(admin|developer|reviewer)\/dashboard/);
    expect(await rowCounts()).toEqual(before);
  });
});

describe("any-role actions still enforce ownership in the service", () => {
  // Control: the SAME inputs succeed for an allowed user, so the refusals below
  // are about permissions, not about badly shaped input.
  it("control: the owner / project reviewer CAN do these things", async () => {
    const { getUserProfileAction } = await import("@/actions/developer.actions");
    const { getPullRequestDetailsAction } = await import("@/actions/pull-request.actions");
    const { getDeveloperFeedbackSummaryAction } = await import("@/actions/feedback.actions");
    const { getReviewThreadAction, changeReviewCommentStatusAction, updateReviewCommentAction } = await import(
      "@/actions/review-comment.actions"
    );
    const { getProjectDetailsAction } = await import("@/actions/project.actions");
    const pr = await makePullRequest(world.project.id, world.otherDev.id);
    const comment = await makeComment(pr.id, world.reviewer.id, world.category.id);

    setActor(world.otherDev);
    expect(await getUserProfileAction({ userId: world.otherDev.id })).toMatchObject({ success: true });
    expect(await getPullRequestDetailsAction({ id: pr.id })).toMatchObject({ success: true });
    expect(await getDeveloperFeedbackSummaryAction({ userId: world.otherDev.id })).toMatchObject({ success: true });

    setActor(world.reviewer);
    expect(await getReviewThreadAction({ pullRequestId: pr.id })).toMatchObject({ success: true });
    expect(await getProjectDetailsAction({ projectId: world.project.id })).toMatchObject({ success: true });
    expect(
      await updateReviewCommentAction({ id: comment.id, comment: "Edited", categoryId: world.category.id, severity: "LOW" })
    ).toMatchObject({ success: true });
    expect(await changeReviewCommentStatusAction({ id: comment.id, status: "RESOLVED" })).toMatchObject({ success: true });
    const { createReviewCommentAction } = await import("@/actions/review-comment.actions");
    expect(
      await createReviewCommentAction({ pullRequestId: pr.id, categoryId: world.category.id, comment: "Please add a null check here.", severity: "LOW" })
    ).toMatchObject({ success: true });

    const { updateUserAction } = await import("@/actions/developer.actions");
    setActor(world.admin);
    expect(
      await updateUserAction({ id: world.otherDev.id, name: "Renamed by admin", email: "renamed@test.local" })
    ).toMatchObject({ success: true });
  });

  it("a developer cannot edit another user's account", async () => {
    const { updateUserAction } = await import("@/actions/developer.actions");
    setActor(world.dev);
    const result = (await updateUserAction({ id: world.otherDev.id, name: "Hacked", email: "hacked@test.local" })) as {
      success: boolean;
    };
    expect(result.success).toBe(false);
    const other = await db.user.findUniqueOrThrow({ where: { id: world.otherDev.id } });
    expect(other.name).not.toBe("Hacked");
  });

  it("a developer cannot read another developer's profile, PR or feedback summary", async () => {
    const { getUserProfileAction } = await import("@/actions/developer.actions");
    const { getPullRequestDetailsAction } = await import("@/actions/pull-request.actions");
    const { getDeveloperFeedbackSummaryAction } = await import("@/actions/feedback.actions");
    const otherPr = await makePullRequest(world.project.id, world.otherDev.id);
    setActor(world.dev);
    expect(await getUserProfileAction({ userId: world.otherDev.id })).toMatchObject({ success: false });
    expect(await getPullRequestDetailsAction({ id: otherPr.id })).toMatchObject({ success: false });
    expect(await getDeveloperFeedbackSummaryAction({ userId: world.otherDev.id })).toMatchObject({ success: false });
  });

  it("a developer cannot resolve a comment, even on their own PR (only dispute)", async () => {
    const { changeReviewCommentStatusAction } = await import("@/actions/review-comment.actions");
    const pr = await makePullRequest(world.project.id, world.dev.id);
    const comment = await makeComment(pr.id, world.reviewer.id, world.category.id);
    setActor(world.dev);
    expect(await changeReviewCommentStatusAction({ id: comment.id, status: "RESOLVED" })).toMatchObject({ success: false });
    expect((await db.reviewComment.findUniqueOrThrow({ where: { id: comment.id } })).status).toBe("OPEN");
  });

  it("a reviewer outside the project cannot comment on, read or change its PRs", async () => {
    const { createReviewCommentAction, changeReviewCommentStatusAction, getReviewThreadAction } = await import(
      "@/actions/review-comment.actions"
    );
    const { getProjectDetailsAction } = await import("@/actions/project.actions");
    const pr = await makePullRequest(world.project.id, world.dev.id);
    const comment = await makeComment(pr.id, world.reviewer.id, world.category.id);
    setActor(world.outsiderReviewer);
    expect(
      await createReviewCommentAction({ pullRequestId: pr.id, categoryId: world.category.id, comment: "Please add a null check here.", severity: "LOW" })
    ).toMatchObject({ success: false });
    expect(await changeReviewCommentStatusAction({ id: comment.id, status: "RESOLVED" })).toMatchObject({ success: false });
    expect(await getReviewThreadAction({ pullRequestId: pr.id })).toMatchObject({ success: false });
    expect(await getProjectDetailsAction({ projectId: world.project.id })).toMatchObject({ success: false });
    expect(await db.reviewComment.count()).toBe(1);
  });

  it("a reviewer cannot edit another reviewer's comment", async () => {
    const { updateReviewCommentAction } = await import("@/actions/review-comment.actions");
    const secondReviewer = world.outsiderReviewer;
    await addMember(world.project.id, secondReviewer.id);
    const pr = await makePullRequest(world.project.id, world.dev.id);
    const comment = await makeComment(pr.id, world.reviewer.id, (await makeCategory()).id);
    setActor(secondReviewer);
    expect(
      await updateReviewCommentAction({ id: comment.id, comment: "Hacked", categoryId: world.category.id, severity: "LOW" })
    ).toMatchObject({ success: false });
    expect((await db.reviewComment.findUniqueOrThrow({ where: { id: comment.id } })).comment).not.toBe("Hacked");
  });
});
