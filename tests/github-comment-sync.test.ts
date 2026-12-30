import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { addMember, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { GITHUB_COMMENT_MESSAGES, GITHUB_MESSAGES } from "@/lib/github";
import { GITHUB_COMMENT_SKIP_REASONS } from "@/services/github-sync.service";
import { getReviewThread } from "@/services/review-comment.service";
import { analyzeAllCategories } from "@/services/feedback-analysis.service";
import { createReviewCommentAction, retryGithubCommentSyncAction } from "@/actions/review-comment.actions";

/**
 * Review comments are also posted to the PR on GitHub when that PR is synced.
 * The real GitHub API is NEVER called: fetch is a mock, and the sync is only
 * enabled (with a fake token) inside these tests.
 */
const TOKEN = "github_pat_TEST_SECRET_never_show_me";
const REPO = "https://github.com/acme/shop";
const GITHUB_PR_NUMBER = 2;
const COMMENT_URL = "https://github.com/acme/shop/pull/2#issuecomment-9876543210";

const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const replyPosted = (id = 9_876_543_210, url = COMMENT_URL) => reply(201, { id, html_url: url });
const enableSync = () => {
  vi.stubEnv("GITHUB_SYNC_ENABLED", "true");
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
};

type World = Awaited<ReturnType<typeof makeWorld>>;
let w: World;
let prId: string;

/** World + a PR owned by `dev` that is already on GitHub as #2. */
async function setup(options: { prOnGithub?: boolean } = {}) {
  w = await makeWorld();
  await db.project.update({ where: { id: w.project.id }, data: { repositoryUrl: REPO } });
  const pr = await makePullRequest(w.project.id, w.dev.id);
  if (options.prOnGithub ?? true) await markOnGithub(pr.id);
  prId = pr.id;
}

const markOnGithub = (id: string) =>
  db.pullRequest.update({
    where: { id },
    data: { githubSyncStatus: "SYNCED", githubPrNumber: GITHUB_PR_NUMBER, githubUrl: `${REPO}/pull/${GITHUB_PR_NUMBER}` },
  });

beforeEach(async () => {
  await resetDb();
  setActor(null);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function addComment(extra: Record<string, unknown> = {}, actor = w.reviewer) {
  setActor(actor);
  const result = await createReviewCommentAction({
    pullRequestId: prId,
    categoryId: w.category.id,
    comment: "Please validate the input @octocat.",
    severity: "HIGH",
    ...extra,
  });
  if (!result.success) throw new Error(`create failed: ${result.error}`);
  return result.data;
}

const githubFields = (id: string) =>
  db.reviewComment.findUniqueOrThrow({
    where: { id },
    select: { githubSyncStatus: true, githubCommentId: true, githubCommentUrl: true, githubSyncError: true, githubSyncedAt: true },
  });

describe("adding a review comment", () => {
  it("PR on GitHub: comment posted, SYNCED with id, url and time stored", async () => {
    await setup();
    enableSync();
    replyPosted();
    const saved = await addComment();

    expect(saved.github).toEqual({ result: "synced", url: COMMENT_URL });
    const stored = await githubFields(saved.comment.id);
    expect(stored).toMatchObject({
      githubSyncStatus: "SYNCED",
      githubCommentId: "9876543210",
      githubCommentUrl: COMMENT_URL,
      githubSyncError: null,
    });
    expect(stored.githubSyncedAt).toBeInstanceOf(Date);

    // posted to the GitHub PR number (not DevGrowth's), formatted, mention neutralised, no email
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`https://api.github.com/repos/acme/shop/issues/${GITHUB_PR_NUMBER}/comments`);
    const body = (JSON.parse(String(init?.body)) as { body: string }).body;
    const [reviewer, category] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: w.reviewer.id } }),
      db.mistakeCategory.findUniqueOrThrow({ where: { id: w.category.id } }),
    ]);
    expect(body).toBe(
      `**[HIGH] ${category.name}** - review comment from ${reviewer.name} (via DevGrowth)\n\n> Please validate the input @\u200Boctocat.`
    );
    expect(body).not.toContain(reviewer.email);
    expect(body).not.toContain(saved.comment.id);
  });

  it("GitHub failure: the comment is still saved, FAILED with a safe message, action still succeeds", async () => {
    await setup();
    enableSync();
    reply(404, { message: "Not Found" });
    setActor(w.reviewer);
    const result = await createReviewCommentAction({
      pullRequestId: prId,
      categoryId: w.category.id,
      comment: "Please validate the input.",
      severity: "LOW",
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.github).toEqual({ result: "failed", message: GITHUB_COMMENT_MESSAGES.prNotFound });
    expect(await db.reviewComment.count()).toBe(1);
    expect(await githubFields(result.data.comment.id)).toMatchObject({
      githubSyncStatus: "FAILED",
      githubCommentId: null,
      githubSyncError: GITHUB_COMMENT_MESSAGES.prNotFound,
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("network error: saved, FAILED, token never in the result", async () => {
    await setup();
    enableSync();
    fetchMock.mockRejectedValueOnce(new TypeError(`fetch failed ${TOKEN}`));
    const saved = await addComment();
    expect(saved.github).toEqual({ result: "failed", message: GITHUB_MESSAGES.unreachable });
    expect(JSON.stringify(saved)).not.toContain(TOKEN);
  });

  it("PR not on GitHub: NOT_SYNCED and GitHub not called", async () => {
    await setup({ prOnGithub: false });
    enableSync();
    const saved = await addComment();
    expect(saved.github).toEqual({ result: "skipped", reason: GITHUB_COMMENT_SKIP_REASONS.pullRequestNotSynced });
    expect((await githubFields(saved.comment.id)).githubSyncStatus).toBe("NOT_SYNCED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("PR whose GitHub sync FAILED: NOT_SYNCED and GitHub not called", async () => {
    await setup({ prOnGithub: false });
    await db.pullRequest.update({ where: { id: prId }, data: { githubSyncStatus: "FAILED", githubSyncError: "x" } });
    enableSync();
    const saved = await addComment();
    expect(saved.github.result).toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sync disabled (the default in tests): GitHub not called, even for a synced PR", async () => {
    await setup();
    const saved = await addComment();
    expect(saved.github).toEqual({ result: "skipped", reason: GITHUB_COMMENT_SKIP_REASONS.disabled });
    expect((await githubFields(saved.comment.id)).githubSyncStatus).toBe("NOT_SYNCED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("project without a repository: GitHub not called", async () => {
    await setup();
    await db.project.update({ where: { id: w.project.id }, data: { repositoryUrl: null } });
    enableSync();
    const saved = await addComment();
    expect(saved.github).toEqual({ result: "skipped", reason: GITHUB_COMMENT_SKIP_REASONS.noRepository });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an admin's comment is posted too", async () => {
    await setup();
    enableSync();
    replyPosted();
    const saved = await addComment({}, w.admin);
    expect(saved.github.result).toBe("synced");
  });
});

describe("DevGrowth stays the source of truth", () => {
  /**
   * Same scenario three times in a fresh database: sync off, GitHub success,
   * GitHub failure. Progress history, the recurring analysis returned by the
   * action, and the per-category analysis must be identical. Ids and generated
   * names differ per run, so only the meaningful values are compared.
   */
  async function runScenario(mode: "off" | "synced" | "failed") {
    await resetDb();
    await setup();
    const secondPr = await makePullRequest(w.project.id, w.dev.id);
    await markOnGithub(secondPr.id);
    if (mode !== "off") enableSync();
    if (mode === "synced") fetchMock.mockImplementation(async () => new Response(JSON.stringify({ id: 1, html_url: COMMENT_URL }), { status: 201 }));
    if (mode === "failed") fetchMock.mockImplementation(async () => new Response("{}", { status: 500 }));

    const first = await addComment({ severity: "HIGH" });
    prId = secondPr.id;
    const second = await addComment({ severity: "LOW" });
    vi.unstubAllEnvs();
    fetchMock.mockReset();

    const normalizeAnalysis = (a: typeof first.analysis) => ({
      distinctPullRequestCount: a.distinctPullRequestCount,
      totalCommentCount: a.totalCommentCount,
      disputedCommentCount: a.disputedCommentCount,
      hasDisputedComments: a.hasDisputedComments,
      isRecurring: a.isRecurring,
      threshold: a.threshold,
      matched: a.matchedPullRequests.map((m) => [m.number, m.commentCount, m.disputedCommentCount]),
    });
    const history = await db.progressHistory.findMany({
      orderBy: { createdAt: "asc" },
      select: { eventType: true, developerId: true, categoryId: true, pullRequest: { select: { number: true } } },
    });
    const comments = await db.reviewComment.findMany({
      orderBy: { createdAt: "asc" },
      select: { severity: true, status: true, comment: true, pullRequest: { select: { number: true } } },
    });
    const allCategories = await analyzeAllCategories(db, w.dev.id, {});
    return {
      afterFirst: normalizeAnalysis(first.analysis),
      afterSecond: normalizeAnalysis(second.analysis),
      history: history.map((h) => [h.eventType, h.developerId === w.dev.id, h.categoryId === w.category.id, h.pullRequest?.number]),
      comments: comments.map((c) => [c.severity, c.status, c.comment, c.pullRequest.number]),
      allCategories: allCategories.map(normalizeAnalysis),
    };
  }

  it("progress history and recurring-risk data are identical whether or not GitHub succeeded", async () => {
    const off = await runScenario("off");
    const synced = await runScenario("synced");
    const failed = await runScenario("failed");

    expect(synced).toEqual(off);
    expect(failed).toEqual(off);
    // and the scenario really did something
    expect(off.afterSecond.isRecurring).toBe(true);
    expect(off.history).toEqual([
      ["MISTAKE_FLAGGED", true, true, 1],
      ["MISTAKE_FLAGGED", true, true, 2],
    ]);
  });
});

describe("retryGithubCommentSyncAction", () => {
  /** A comment whose first GitHub attempt failed. */
  async function failedComment() {
    await setup();
    enableSync();
    reply(500, {});
    const saved = await addComment();
    expect(saved.github.result).toBe("failed");
    fetchMock.mockReset();
    return saved.comment.id;
  }

  it("the comment's author can retry a FAILED post -> SYNCED", async () => {
    const id = await failedComment();
    replyPosted(42, `${REPO}/pull/2#issuecomment-42`);
    setActor(w.reviewer);
    expect(await retryGithubCommentSyncAction({ id })).toEqual({
      success: true,
      data: { result: "synced", url: `${REPO}/pull/2#issuecomment-42` },
    });
    expect(await githubFields(id)).toMatchObject({ githubSyncStatus: "SYNCED", githubCommentId: "42", githubSyncError: null });
  });

  it("an admin can retry", async () => {
    const id = await failedComment();
    replyPosted();
    setActor(w.admin);
    const result = await retryGithubCommentSyncAction({ id });
    expect(result.success && result.data.result).toBe("synced");
  });

  it("a NOT_SYNCED comment on a synced PR can be retried (e.g. written while the sync was off)", async () => {
    await setup();
    const saved = await addComment(); // sync off -> NOT_SYNCED
    enableSync();
    replyPosted();
    setActor(w.reviewer);
    const result = await retryGithubCommentSyncAction({ id: saved.comment.id });
    expect(result.success && result.data.result).toBe("synced");
  });

  it("other users are blocked and GitHub is not called", async () => {
    const id = await failedComment();
    const otherReviewer = await makeUser("REVIEWER");
    await addMember(w.project.id, otherReviewer.id);
    // another reviewer on the project, and a reviewer outside it
    for (const actor of [otherReviewer, w.outsiderReviewer]) {
      setActor(actor);
      expect((await retryGithubCommentSyncAction({ id })).success).toBe(false);
    }
    // developers: stopped by the role guard (redirect) before anything runs
    for (const actor of [w.dev, w.otherDev]) {
      setActor(actor);
      await expect(retryGithubCommentSyncAction({ id })).rejects.toThrow(/^NEXT_REDIRECT/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await githubFields(id)).githubSyncStatus).toBe("FAILED");
  });

  it("blocked when already SYNCED (never posts twice)", async () => {
    await setup();
    enableSync();
    replyPosted();
    const saved = await addComment();
    fetchMock.mockReset();
    setActor(w.reviewer);
    expect(await retryGithubCommentSyncAction({ id: saved.comment.id })).toEqual({
      success: false,
      error: GITHUB_COMMENT_SKIP_REASONS.alreadySynced,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocked when a GitHub comment id exists even if the status says otherwise", async () => {
    const id = await failedComment();
    await db.reviewComment.update({ where: { id }, data: { githubCommentId: "123" } });
    setActor(w.admin);
    expect((await retryGithubCommentSyncAction({ id })).success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocked when the PR is not on GitHub", async () => {
    await setup({ prOnGithub: false });
    const saved = await addComment();
    enableSync();
    setActor(w.reviewer);
    expect(await retryGithubCommentSyncAction({ id: saved.comment.id })).toEqual({
      success: false,
      error: GITHUB_COMMENT_SKIP_REASONS.pullRequestNotSynced,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains when the sync is turned off", async () => {
    const id = await failedComment();
    vi.stubEnv("GITHUB_SYNC_ENABLED", "false");
    setActor(w.reviewer);
    expect(await retryGithubCommentSyncAction({ id })).toEqual({
      success: false,
      error: GITHUB_COMMENT_SKIP_REASONS.disabled,
    });
  });

  it("two retries at the same moment send only one request to GitHub", async () => {
    const id = await failedComment();
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (release = resolve)));
    setActor(w.reviewer);
    const first = retryGithubCommentSyncAction({ id });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const second = await retryGithubCommentSyncAction({ id });
    release(new Response(JSON.stringify({ id: 7, html_url: COMMENT_URL }), { status: 201 }));

    expect(second).toEqual({ success: true, data: { result: "skipped", reason: GITHUB_COMMENT_SKIP_REASONS.running } });
    expect((await first).success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await githubFields(id)).githubCommentId).toBe("7");
  });
});

describe("review thread GitHub data", () => {
  it("marks whether the PR is on GitHub and includes each comment's GitHub state", async () => {
    await setup();
    enableSync();
    replyPosted();
    await addComment();
    const thread = await getReviewThread(w.dev, prId);
    expect(thread.pullRequestOnGithub).toBe(true);
    expect(thread.comments[0]).toMatchObject({ githubSyncStatus: "SYNCED", githubCommentUrl: COMMENT_URL, githubSyncError: null });
  });

  it("is false for a PR that is not on GitHub", async () => {
    await setup({ prOnGithub: false });
    expect((await getReviewThread(w.reviewer, prId)).pullRequestOnGithub).toBe(false);
  });
});
