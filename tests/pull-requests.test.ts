import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { addMember, makeComment, makeProject, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { createPullRequestSchema } from "@/validations/pull-request.schema";
import {
  createPullRequest,
  deletePullRequest,
  getPullRequestDetails,
  listPullRequests,
  updatePullRequest,
  updatePullRequestStatus,
} from "@/services/pull-request.service";
import { createPullRequestAction } from "@/actions/pull-request.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const BRANCHES = { sourceBranch: "feature/login", targetBranch: "main" };

const prInput = (projectId: string, developerId: string, title = "Add login") =>
  createPullRequestSchema.parse({ projectId, developerId, title, ...BRANCHES });

describe("pull request validation", () => {
  it("defaults status to OPEN and ignores a client-sent number", () => {
    const parsed = createPullRequestSchema.parse({
      projectId: "p",
      developerId: "d",
      title: " T ",
      number: 999,
      ...BRANCHES,
    });
    expect(parsed).toEqual({
      projectId: "p",
      developerId: "d",
      title: "T",
      description: null,
      status: "OPEN",
      sourceBranch: "feature/login",
      targetBranch: "main",
      reviewerId: null,
    });
  });

  it("rejects an unknown status", () => {
    const result = createPullRequestSchema.safeParse({ projectId: "p", developerId: "d", title: "T", status: "DONE" });
    expect(result.error?.issues[0]?.message).toBe("Choose a valid status.");
  });
});

describe("pull request service", () => {
  it("numbers PRs 1, 2, 3 per project, independently for each project", async () => {
    const { admin, dev, project } = await makeWorld();
    const other = await makeProject();
    await addMember(other.id, dev.id);

    const a = await createPullRequest(admin, prInput(project.id, dev.id));
    const b = await createPullRequest(admin, prInput(project.id, dev.id));
    const c = await createPullRequest(admin, prInput(other.id, dev.id));
    expect([a.number, b.number, c.number]).toEqual([1, 2, 1]);
  });

  it("assigns unique numbers when PRs are created at the same time", async () => {
    const { admin, dev, project } = await makeWorld();
    const created = await Promise.all(
      Array.from({ length: 4 }, (_, i) => createPullRequest(admin, prInput(project.id, dev.id, `PR ${i}`)))
    );
    expect(created.map((pr) => pr.number).sort()).toEqual([1, 2, 3, 4]);
  });

  it("a developer can create their own PR but not one for someone else", async () => {
    const { dev, otherDev, project } = await makeWorld();
    const mine = await createPullRequest(dev, prInput(project.id, dev.id));
    expect(mine.developer.id).toBe(dev.id);
    await expect(createPullRequest(dev, prInput(project.id, otherDev.id))).rejects.toThrow(
      "You can only create pull requests for yourself."
    );
  });

  it("the developer must be a member of the project", async () => {
    const { admin, outsiderDev, project } = await makeWorld();
    await expect(createPullRequest(admin, prInput(project.id, outsiderDev.id))).rejects.toThrow(
      "The developer must be a member of this project."
    );
    // and a developer cannot create a PR in a project they do not belong to
    await expect(createPullRequest(outsiderDev, prInput(project.id, outsiderDev.id))).rejects.toThrow(
      "The developer must be a member of this project."
    );
  });

  it("only users with the DEVELOPER role can own PRs; reviewers cannot create PRs", async () => {
    const { admin, reviewer, project } = await makeWorld();
    await expect(createPullRequest(admin, prInput(project.id, reviewer.id))).rejects.toThrow(/Developer role/);
    await expect(createPullRequest(reviewer, prInput(project.id, reviewer.id))).rejects.toThrow(
      "Reviewers cannot create pull requests."
    );
  });

  it("missing project or developer gives 'not found'", async () => {
    const { admin, dev, project } = await makeWorld();
    await expect(createPullRequest(admin, prInput("missing", dev.id))).rejects.toThrow("Project was not found.");
    await expect(createPullRequest(admin, prInput(project.id, "missing"))).rejects.toThrow("Developer was not found.");
  });

  it("owner can edit; other developers and reviewers cannot edit", async () => {
    const { dev, otherDev, reviewer, project } = await makeWorld();
    const pr = await createPullRequest(dev, prInput(project.id, dev.id));
    const edit = { id: pr.id, title: "Renamed", description: null, status: "IN_REVIEW" as const };

    expect((await updatePullRequest(dev, edit)).title).toBe("Renamed");
    // otherDev cannot even see it -> 404; the reviewer can see it but not edit -> forbidden
    await expect(updatePullRequest(otherDev, edit)).rejects.toThrow("Pull request was not found.");
    await expect(updatePullRequest(reviewer, edit)).rejects.toThrow("You cannot change this pull request.");
  });

  it("project reviewers can change status; outsiders cannot", async () => {
    const { dev, reviewer, outsiderReviewer, project } = await makeWorld();
    const pr = await createPullRequest(dev, prInput(project.id, dev.id));
    const updated = await updatePullRequestStatus(reviewer, { id: pr.id, status: "CHANGES_REQUESTED" });
    expect(updated.status).toBe("CHANGES_REQUESTED");
    await expect(updatePullRequestStatus(outsiderReviewer, { id: pr.id, status: "MERGED" })).rejects.toThrow(
      "Pull request was not found."
    );
  });

  it("read access: owner, admin, project reviewer — not other developers", async () => {
    const { admin, dev, otherDev, reviewer, outsiderReviewer, project, category } = await makeWorld();
    const pr = await createPullRequest(dev, prInput(project.id, dev.id));
    await makeComment(pr.id, reviewer.id, category.id);

    const details = await getPullRequestDetails(dev, pr.id);
    expect(details.reviewComments).toHaveLength(1);
    await expect(getPullRequestDetails(admin, pr.id)).resolves.toBeTruthy();
    await expect(getPullRequestDetails(reviewer, pr.id)).resolves.toBeTruthy();
    await expect(getPullRequestDetails(otherDev, pr.id)).rejects.toThrow("Pull request was not found.");
    await expect(getPullRequestDetails(outsiderReviewer, pr.id)).rejects.toThrow("Pull request was not found.");
    await expect(getPullRequestDetails(admin, "missing")).rejects.toThrow("Pull request was not found.");
  });

  it("listPullRequests filters by visibility", async () => {
    const { admin, dev, otherDev, reviewer, outsiderReviewer, project } = await makeWorld();
    await createPullRequest(dev, prInput(project.id, dev.id));
    await createPullRequest(otherDev, prInput(project.id, otherDev.id));

    expect(await listPullRequests(admin)).toHaveLength(2);
    expect(await listPullRequests(reviewer)).toHaveLength(2);
    expect(await listPullRequests(dev)).toHaveLength(1);
    expect(await listPullRequests(outsiderReviewer)).toHaveLength(0);
  });

  it("delete is admin-only, cascades comments and keeps history with pullRequestId = null", async () => {
    const { admin, dev, reviewer, project, category } = await makeWorld();
    const pr = await createPullRequest(dev, prInput(project.id, dev.id));
    await makeComment(pr.id, reviewer.id, category.id);
    await db.progressHistory.create({
      data: { developerId: dev.id, categoryId: category.id, eventType: "MISTAKE_FLAGGED", pullRequestId: pr.id },
    });

    await expect(deletePullRequest(dev, pr.id)).rejects.toThrow("Only admins can delete pull requests.");
    await deletePullRequest(admin, pr.id);
    expect(await db.reviewComment.count()).toBe(0);
    const history = await db.progressHistory.findFirstOrThrow();
    expect(history.pullRequestId).toBeNull();
    await expect(deletePullRequest(admin, pr.id)).rejects.toThrow("Pull request was not found.");
  });

  it("a developer who owns PRs cannot be deleted (onDelete: Restrict -> P2003)", async () => {
    const { dev, project } = await makeWorld();
    await createPullRequest(dev, prInput(project.id, dev.id));
    await expect(db.user.delete({ where: { id: dev.id } })).rejects.toMatchObject({ code: "P2003" });
  });
});

describe("pull request actions", () => {
  it("reviewers are blocked at the guard", async () => {
    const { reviewer, project, dev } = await makeWorld();
    setActor(reviewer);
    await expect(createPullRequestAction({ projectId: project.id, developerId: dev.id, title: "X", ...BRANCHES })).rejects.toThrow(
      /NEXT_REDIRECT/
    );
  });

  it("returns field errors and friendly service errors", async () => {
    const { dev, outsiderDev, project } = await makeWorld();
    setActor(dev);
    const invalid = await createPullRequestAction({ projectId: project.id, developerId: dev.id, title: "", ...BRANCHES });
    expect(invalid.success === false && invalid.fieldErrors?.title).toEqual(["Title is required."]);

    setActor(outsiderDev);
    expect(await createPullRequestAction({ projectId: project.id, title: "X", ...BRANCHES })).toEqual({
      success: false,
      error: "The developer must be a member of this project.",
    });
  });

  it("a developer's developerId comes from the session, never from the client (D6)", async () => {
    const { dev, otherDev, project } = await makeWorld();
    setActor(dev);
    // the browser tries to create a PR in someone else's name...
    const result = await createPullRequestAction({ projectId: project.id, developerId: otherDev.id, title: "X", ...BRANCHES });
    // ...but it is created for the logged-in developer
    expect(result.success && result.data.developer.id).toBe(dev.id);
    expect(await db.pullRequest.count({ where: { developerId: otherDev.id } })).toBe(0);
  });
});
