import type { GithubSyncStatus, PullRequestStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { getGithubConfig } from "@/lib/github-config";
import { buildGithubPullRequestBody, createGithubPullRequest, parseRepositoryUrl } from "@/lib/github";

/**
 * Opens a DevGrowth pull request on GitHub and stores the result on the PR.
 * Runs AFTER the DevGrowth PR is saved, outside its transaction: GitHub can
 * never fail or roll back the DevGrowth PR. This function never throws.
 *
 *   synced   GitHub PR created; number, url and githubSyncedAt stored
 *   failed   GitHub refused or was unreachable; FAILED + a user-safe message stored
 *   skipped  nothing sent and nothing stored (sync off, no repository,
 *            MERGED/CLOSED, no branches, or already on GitHub)
 */
export type GithubSyncOutcome =
  | { result: "synced"; number: number; url: string }
  | { result: "failed"; message: string }
  | { result: "skipped"; reason: string };

/** Only pull requests that are still open in some form are opened on GitHub. */
export const GITHUB_SYNCABLE_STATUSES: readonly PullRequestStatus[] = ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"];

export const GITHUB_SKIP_REASONS = {
  disabled: "GitHub sync is turned off.",
  alreadySynced: "This pull request is already on GitHub.",
  finished: "Merged or closed pull requests are not opened on GitHub.",
  noRepository: "This project has no GitHub repository.",
  noBranches: "This pull request has no branches recorded.",
  running: "A GitHub sync for this pull request is already running.",
} as const;

const SAVE_FAILED = "Could not save the GitHub result in DevGrowth. Check GitHub before retrying.";

type SyncCandidate = {
  status: PullRequestStatus;
  githubPrNumber: number | null;
  githubSyncStatus: GithubSyncStatus;
  sourceBranch: string | null;
  targetBranch: string | null;
  project: { repositoryUrl: string | null };
};

/** Why this PR must NOT be sent to GitHub, or null when it may be. */
export function getGithubSkipReason(pr: SyncCandidate): string | null {
  if (!getGithubConfig()) return GITHUB_SKIP_REASONS.disabled;
  // never create a second GitHub PR for the same DevGrowth PR
  if (pr.githubPrNumber !== null || pr.githubSyncStatus === "SYNCED") return GITHUB_SKIP_REASONS.alreadySynced;
  if (!GITHUB_SYNCABLE_STATUSES.includes(pr.status)) return GITHUB_SKIP_REASONS.finished;
  if (!parseRepositoryUrl(pr.project.repositoryUrl)) return GITHUB_SKIP_REASONS.noRepository;
  if (!pr.sourceBranch || !pr.targetBranch) return GITHUB_SKIP_REASONS.noBranches;
  return null;
}

/** PR ids being sent to GitHub right now (stops a double click from sending twice). */
const inFlight = new Set<string>();

export async function syncPullRequestToGithub(pullRequestId: string): Promise<GithubSyncOutcome> {
  // Cheap check first: with the sync off, the database is not even read.
  if (!getGithubConfig()) return { result: "skipped", reason: GITHUB_SKIP_REASONS.disabled };
  if (inFlight.has(pullRequestId)) return { result: "skipped", reason: GITHUB_SKIP_REASONS.running };
  inFlight.add(pullRequestId);
  try {
    const pr = await db.pullRequest.findUnique({
      where: { id: pullRequestId },
      select: {
        title: true,
        description: true,
        status: true,
        sourceBranch: true,
        targetBranch: true,
        githubPrNumber: true,
        githubSyncStatus: true,
        developer: { select: { name: true } },
        project: { select: { repositoryUrl: true } },
      },
    });
    if (!pr) return { result: "skipped", reason: "Pull request was not found." };
    const reason = getGithubSkipReason(pr);
    const repository = parseRepositoryUrl(pr.project.repositoryUrl);
    if (reason || !repository || !pr.sourceBranch || !pr.targetBranch) {
      return { result: "skipped", reason: reason ?? GITHUB_SKIP_REASONS.noBranches };
    }

    const github = await createGithubPullRequest({
      ...repository,
      title: pr.title,
      body: buildGithubPullRequestBody(pr.description, pr.developer.name),
      head: pr.sourceBranch,
      base: pr.targetBranch,
    });

    if (github.ok) {
      // `githubPrNumber: null` in the filter: never overwrite an earlier successful sync
      await db.pullRequest.updateMany({
        where: { id: pullRequestId, githubPrNumber: null },
        data: {
          githubSyncStatus: "SYNCED",
          githubPrNumber: github.number,
          githubUrl: github.url,
          githubSyncError: null,
          githubSyncedAt: new Date(),
        },
      });
      return { result: "synced", number: github.number, url: github.url };
    }

    await db.pullRequest.updateMany({
      where: { id: pullRequestId, githubSyncStatus: { not: "SYNCED" } },
      data: { githubSyncStatus: "FAILED", githubSyncError: github.message },
    });
    return { result: "failed", message: github.message };
  } catch (error) {
    // Unexpected (e.g. the database write failed). The DevGrowth PR is already saved.
    // Log only the error name: messages could include request details.
    console.error("GitHub sync failed unexpectedly:", error instanceof Error ? error.name : "unknown error");
    return { result: "failed", message: SAVE_FAILED };
  } finally {
    inFlight.delete(pullRequestId);
  }
}
