import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { GITHUB_MESSAGES } from "@/lib/github";
import { GITHUB_SKIP_REASONS } from "@/services/github-sync.service";
import { getPullRequestDetails } from "@/services/pull-request.service";
import { createPullRequestAction, retryGithubSyncAction } from "@/actions/pull-request.actions";

/**
 * GitHub sync on pull request creation and the retry action.
 * The real GitHub API is NEVER called: fetch is a mock, and the sync is only
 * enabled (with a fake token) inside these tests.
 */
const TOKEN = "github_pat_TEST_SECRET_never_show_me";
const REPO = "https://github.com/acme/shop";
const GITHUB_PR_URL = "https://github.com/acme/shop/pull/7";

const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const replyCreated = (number = 7, url = GITHUB_PR_URL) => reply(201, { number, html_url: url });
const enableSync = () => {
  vi.stubEnv("GITHUB_SYNC_ENABLED", "true");
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
};

type World = Awaited<ReturnType<typeof makeWorld>>;
let w: World;

beforeEach(async () => {
  await resetDb();
  setActor(null);
  vi.stubGlobal("fetch", fetchMock);
  w = await makeWorld();
  await db.project.update({ where: { id: w.project.id }, data: { repositoryUrl: REPO } });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const prInput = (extra: Record<string, unknown> = {}) => ({
  projectId: w.project.id,
  developerId: w.dev.id,
  title: "Add login",
  description: "Adds the login form.",
  sourceBranch: "feature/login",
  targetBranch: "main",
  ...extra,
});

async function createAsDev(extra: Record<string, unknown> = {}) {
  setActor(w.dev);
  const result = await createPullRequestAction(prInput(extra));
  if (!result.success) throw new Error(`create failed: ${result.error}`);
  return result.data;
}

const githubFields = (id: string) =>
  db.pullRequest.findUniqueOrThrow({
    where: { id },
    select: { githubSyncStatus: true, githubPrNumber: true, githubUrl: true, githubSyncError: true, githubSyncedAt: true },
  });

describe("creating a pull request", () => {
  it("sync disabled (the default in tests): PR saved, NOT_SYNCED, GitHub never called", async () => {
    const pr = await createAsDev();
    expect(pr.github).toEqual({ result: "skipped", reason: GITHUB_SKIP_REASONS.disabled });
    expect(await githubFields(pr.id)).toEqual({
      githubSyncStatus: "NOT_SYNCED",
      githubPrNumber: null,
      githubUrl: null,
      githubSyncError: null,
      githubSyncedAt: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("enabled without a token: skipped, GitHub never called", async () => {
    vi.stubEnv("GITHUB_SYNC_ENABLED", "true");
    const pr = await createAsDev();
    expect(pr.github.result).toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("success: SYNCED with number, url and time stored; the action returns the outcome", async () => {
    enableSync();
    replyCreated();
    const pr = await createAsDev();

    expect(pr.github).toEqual({ result: "synced", number: 7, url: GITHUB_PR_URL });
    expect(pr.number).toBe(1); // DevGrowth's own number is unchanged
    const stored = await githubFields(pr.id);
    expect(stored).toMatchObject({ githubSyncStatus: "SYNCED", githubPrNumber: 7, githubUrl: GITHUB_PR_URL, githubSyncError: null });
    expect(stored.githubSyncedAt).toBeInstanceOf(Date);

    // what was sent: the project's repository, the branches, description + attribution, no email
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/acme/shop/pulls");
    const sent = JSON.parse(String(init?.body)) as Record<string, string>;
    const developer = await db.user.findUniqueOrThrow({ where: { id: w.dev.id } });
    expect(sent).toEqual({
      title: "Add login",
      head: "feature/login",
      base: "main",
      body: `Adds the login form.\n\n---\nCreated from DevGrowth by ${developer.name}`,
    });
    expect(String(init?.body)).not.toContain(developer.email);
  });

  it("GitHub failure: the PR is still saved, FAILED with a user-safe message, action still succeeds", async () => {
    enableSync();
    reply(422, { message: "Validation Failed", errors: [{ code: "custom", message: "No commits between main and feature/login" }] });
    setActor(w.dev);
    const result = await createPullRequestAction(prInput());

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.github).toEqual({ result: "failed", message: "No commits between main and feature/login" });
    expect(await db.pullRequest.count()).toBe(1);
    expect(await githubFields(result.data.id)).toMatchObject({
      githubSyncStatus: "FAILED",
      githubPrNumber: null,
      githubSyncError: "No commits between main and feature/login",
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("network error / bad token: still saved, FAILED, token never in the result", async () => {
    enableSync();
    fetchMock.mockRejectedValueOnce(new TypeError(`fetch failed ${TOKEN}`));
    const offline = await createAsDev({ title: "Offline" });
    expect(offline.github).toEqual({ result: "failed", message: GITHUB_MESSAGES.unreachable });

    reply(401, { message: "Bad credentials" });
    const badToken = await createAsDev({ title: "Bad token" });
    expect(badToken.github).toEqual({ result: "failed", message: GITHUB_MESSAGES.badToken });

    expect(await db.pullRequest.count()).toBe(2);
    expect(JSON.stringify([offline, badToken])).not.toContain(TOKEN);
  });

  it.each(["MERGED", "CLOSED"])("created as %s: NOT_SYNCED and GitHub not called", async (status) => {
    enableSync();
    const pr = await createAsDev({ status });
    expect(pr.github).toEqual({ result: "skipped", reason: GITHUB_SKIP_REASONS.finished });
    expect((await githubFields(pr.id)).githubSyncStatus).toBe("NOT_SYNCED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["IN_REVIEW", "CHANGES_REQUESTED"])("created as %s: synced", async (status) => {
    enableSync();
    replyCreated();
    const pr = await createAsDev({ status });
    expect(pr.github.result).toBe("synced");
  });

  it("project without a repository: NOT_SYNCED and GitHub not called", async () => {
    enableSync();
    await db.project.update({ where: { id: w.project.id }, data: { repositoryUrl: null } });
    const pr = await createAsDev();
    expect(pr.github).toEqual({ result: "skipped", reason: GITHUB_SKIP_REASONS.noRepository });
    expect((await githubFields(pr.id)).githubSyncStatus).toBe("NOT_SYNCED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the detail page data includes the GitHub fields", async () => {
    enableSync();
    replyCreated();
    const pr = await createAsDev();
    const details = await getPullRequestDetails(w.dev, pr.id);
    expect(details).toMatchObject({ githubSyncStatus: "SYNCED", githubPrNumber: 7, githubUrl: GITHUB_PR_URL, githubSyncError: null });
  });
});

describe("retryGithubSyncAction", () => {
  /** A PR whose first GitHub attempt failed. */
  async function failedPr(extra: Record<string, unknown> = {}) {
    enableSync();
    reply(500, {});
    const pr = await createAsDev(extra);
    expect(pr.github.result).toBe("failed");
    fetchMock.mockReset();
    return pr;
  }

  it("the PR's own developer can retry a FAILED sync -> SYNCED", async () => {
    const pr = await failedPr();
    replyCreated(9, "https://github.com/acme/shop/pull/9");
    setActor(w.dev);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result).toEqual({ success: true, data: { result: "synced", number: 9, url: "https://github.com/acme/shop/pull/9" } });
    expect(await githubFields(pr.id)).toMatchObject({ githubSyncStatus: "SYNCED", githubPrNumber: 9, githubSyncError: null });
  });

  it("an admin can retry", async () => {
    const pr = await failedPr();
    replyCreated();
    setActor(w.admin);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result.success && result.data.result).toBe("synced");
  });

  it("a failed retry stays FAILED with the new message", async () => {
    const pr = await failedPr();
    reply(404, {});
    setActor(w.dev);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result).toEqual({ success: true, data: { result: "failed", message: GITHUB_MESSAGES.noAccess } });
    expect(await githubFields(pr.id)).toMatchObject({ githubSyncStatus: "FAILED", githubSyncError: GITHUB_MESSAGES.noAccess });
  });

  it("other users are blocked and GitHub is not called", async () => {
    const pr = await failedPr();
    // other developers: refused by the service (not their PR)
    for (const actor of [w.otherDev, w.outsiderDev]) {
      setActor(actor);
      const result = await retryGithubSyncAction({ id: pr.id });
      expect(result.success).toBe(false);
    }
    // reviewers: stopped by the role guard before anything runs (redirect)
    for (const actor of [w.reviewer, w.outsiderReviewer]) {
      setActor(actor);
      await expect(retryGithubSyncAction({ id: pr.id })).rejects.toThrow(/^NEXT_REDIRECT/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await githubFields(pr.id)).githubSyncStatus).toBe("FAILED");
  });

  it("blocked when already SYNCED (never creates a second GitHub PR)", async () => {
    enableSync();
    replyCreated();
    const pr = await createAsDev();
    fetchMock.mockReset();
    setActor(w.dev);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result).toEqual({ success: false, error: "This pull request is already on GitHub as #7." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocked when a GitHub number exists even if the status says otherwise", async () => {
    const pr = await failedPr();
    await db.pullRequest.update({ where: { id: pr.id }, data: { githubPrNumber: 3 } });
    setActor(w.admin);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result.success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["MERGED", "CLOSED"] as const)("blocked when the PR is %s", async (status) => {
    const pr = await failedPr();
    await db.pullRequest.update({ where: { id: pr.id }, data: { status } });
    setActor(w.dev);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result).toEqual({ success: false, error: GITHUB_SKIP_REASONS.finished });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("works for a NOT_SYNCED PR once the sync is turned on", async () => {
    const pr = await createAsDev(); // sync off -> NOT_SYNCED
    enableSync();
    replyCreated();
    setActor(w.dev);
    const result = await retryGithubSyncAction({ id: pr.id });
    expect(result.success && result.data.result).toBe("synced");
  });

  it("explains when the sync is turned off", async () => {
    const pr = await failedPr();
    vi.stubEnv("GITHUB_SYNC_ENABLED", "false");
    setActor(w.dev);
    expect(await retryGithubSyncAction({ id: pr.id })).toEqual({ success: false, error: GITHUB_SKIP_REASONS.disabled });
  });

  it("two retries at the same moment send only one request to GitHub", async () => {
    const pr = await failedPr();
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (release = resolve)));
    setActor(w.dev);
    const first = retryGithubSyncAction({ id: pr.id });
    // let the first retry reach fetch before the second one starts
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const second = await retryGithubSyncAction({ id: pr.id });
    release(new Response(JSON.stringify({ number: 7, html_url: GITHUB_PR_URL }), { status: 201 }));

    expect(second).toEqual({ success: true, data: { result: "skipped", reason: GITHUB_SKIP_REASONS.running } });
    expect((await first).success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await githubFields(pr.id)).githubPrNumber).toBe(7);
  });

  it("rejects an invalid id", async () => {
    setActor(w.dev);
    const result = await retryGithubSyncAction({ id: "" });
    expect(result.success).toBe(false);
  });
});
