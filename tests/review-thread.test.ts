import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeComment, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { allowedTransitions } from "@/services/comment-status";
import { getReviewThread } from "@/services/review-comment.service";
import { listPullRequestFormOptions } from "@/services/pull-request.service";

beforeEach(resetDb);

describe("allowedTransitions (buttons to show)", () => {
  it("follows the transition table", () => {
    expect(allowedTransitions("OPEN", ["PROJECT_REVIEWER"])).toEqual(["RESOLVED", "NOT_APPLICABLE"]);
    expect(allowedTransitions("OPEN", ["PR_DEVELOPER"])).toEqual(["DISPUTED"]);
    expect(allowedTransitions("OPEN", ["ADMIN"])).toEqual(["RESOLVED", "DISPUTED", "NOT_APPLICABLE"]);
    expect(allowedTransitions("DISPUTED", ["PROJECT_REVIEWER"])).toEqual(["OPEN", "RESOLVED", "NOT_APPLICABLE"]);
    expect(allowedTransitions("RESOLVED", ["PR_DEVELOPER"])).toEqual([]);
    expect(allowedTransitions("RESOLVED", [])).toEqual([]);
  });
});

describe("getReviewThread", () => {
  async function setup() {
    const w = await makeWorld();
    const pr = await makePullRequest(w.project.id, w.dev.id);
    const secondReviewer = await makeUser("REVIEWER");
    await addMember(w.project.id, secondReviewer.id);
    const open = await makeComment(pr.id, w.reviewer.id, w.category.id);
    const resolved = await makeComment(pr.id, w.reviewer.id, w.category.id, { status: "RESOLVED" });
    return { ...w, pr, secondReviewer, open, resolved };
  }

  it("the author reviewer can edit and resolve; sees no dispute button", async () => {
    const s = await setup();
    const thread = await getReviewThread(s.reviewer, s.pr.id);
    expect(thread.canComment).toBe(true);
    const open = thread.comments.find((c) => c.id === s.open.id);
    expect(open).toMatchObject({ canEdit: true, allowedStatuses: ["RESOLVED", "NOT_APPLICABLE"] });
    expect(thread.comments.find((c) => c.id === s.resolved.id)?.allowedStatuses).toEqual(["OPEN"]);
  });

  it("another reviewer on the project can change status but not edit someone else's comment", async () => {
    const s = await setup();
    const open = (await getReviewThread(s.secondReviewer, s.pr.id)).comments.find((c) => c.id === s.open.id);
    expect(open).toMatchObject({ canEdit: false, allowedStatuses: ["RESOLVED", "NOT_APPLICABLE"] });
  });

  it("the PR's developer can only dispute open comments and cannot comment", async () => {
    const s = await setup();
    const thread = await getReviewThread(s.dev, s.pr.id);
    expect(thread.canComment).toBe(false);
    expect(thread.comments.map((c) => [c.status, c.allowedStatuses, c.canEdit])).toEqual([
      ["OPEN", ["DISPUTED"], false],
      ["RESOLVED", [], false],
    ]);
  });

  it("admin can do everything", async () => {
    const s = await setup();
    const thread = await getReviewThread(s.admin, s.pr.id);
    expect(thread.canComment).toBe(true);
    expect(thread.comments.every((c) => c.canEdit)).toBe(true);
  });

  it("outsiders and other developers get 'not found'", async () => {
    const s = await setup();
    await expect(getReviewThread(s.outsiderReviewer, s.pr.id)).rejects.toThrow("Pull request was not found.");
    await expect(getReviewThread(s.otherDev, s.pr.id)).rejects.toThrow("Pull request was not found.");
    await expect(getReviewThread(s.admin, "missing")).rejects.toThrow("Pull request was not found.");
  });

  it("never exposes reviewer ids or password hashes", async () => {
    const s = await setup();
    const json = JSON.stringify(await getReviewThread(s.dev, s.pr.id));
    expect(json).not.toContain("reviewerId");
    expect(json).not.toContain("passwordHash");
  });
});

describe("listPullRequestFormOptions", () => {
  it("admin gets every project with its developer members (not reviewers)", async () => {
    const w = await makeWorld();
    const [project] = await listPullRequestFormOptions(w.admin);
    expect(project?.developers.map((d) => d.id).sort()).toEqual([w.dev.id, w.otherDev.id].sort());
  });

  it("a developer gets only their projects and only themself", async () => {
    const w = await makeWorld();
    const options = await listPullRequestFormOptions(w.dev);
    expect(options).toEqual([
      {
        id: w.project.id,
        name: w.project.name,
        repositoryUrl: null,
        developers: [expect.objectContaining({ id: w.dev.id })],
        reviewers: [expect.objectContaining({ id: w.reviewer.id })],
      },
    ]);
    expect(await listPullRequestFormOptions(w.outsiderDev)).toEqual([]);
  });

  it("reviewers cannot create pull requests", async () => {
    const w = await makeWorld();
    await expect(listPullRequestFormOptions(w.reviewer)).rejects.toThrow("Reviewers cannot create pull requests.");
  });
});
