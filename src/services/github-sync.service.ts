import type { GithubSyncStatus, PullRequestStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { getGithubConfig } from "@/lib/github-config";
import {
  buildGithubPullRequestBody,
  createGithubPullRequest,
  createGithubPullRequestComment,
  formatGithubComment,
  parseRepositoryUrl,
} from "@/lib/github";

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
type GithubSyncNotDone = { result: "failed"; message: string } | { result: "skipped"; reason: string };

export type GithubSyncOutcome = { result: "synced"; number: number; url: string } | GithubSyncNotDone;

/** Same as above for a review comment ("synced" carries the comment's GitHub link). */
export type GithubCommentSyncOutcome = { result: "synced"; url: string } | GithubSyncNotDone;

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

// ---------- Review comments ----------
//
// Only NEW comments are posted (DevGrowth -> GitHub). Category, severity and
// status stay in DevGrowth; edits, deletes and status changes are not synced.
// Same outcome type and same rules as above: never throws, never undoes the
// DevGrowth comment, and a comment is linked to at most one GitHub comment.

export const GITHUB_COMMENT_SKIP_REASONS = {
  disabled: GITHUB_SKIP_REASONS.disabled,
  alreadySynced: "This comment is already on GitHub.",
  pullRequestNotSynced: "The pull request is not on GitHub.",
  noRepository: GITHUB_SKIP_REASONS.noRepository,
  running: "This comment is already being posted to GitHub.",
} as const;

type CommentSyncCandidate = {
  githubCommentId: string | null;
  githubSyncStatus: GithubSyncStatus;
  pullRequest: {
    githubSyncStatus: GithubSyncStatus;
    githubPrNumber: number | null;
    project: { repositoryUrl: string | null };
  };
};

/** Why this comment must NOT be posted to GitHub, or null when it may be. */
export function getCommentGithubSkipReason(comment: CommentSyncCandidate): string | null {
  if (!getGithubConfig()) return GITHUB_COMMENT_SKIP_REASONS.disabled;
  // never post the same DevGrowth comment twice
  if (comment.githubCommentId !== null || comment.githubSyncStatus === "SYNCED") {
    return GITHUB_COMMENT_SKIP_REASONS.alreadySynced;
  }
  const pr = comment.pullRequest;
  if (pr.githubSyncStatus !== "SYNCED" || pr.githubPrNumber === null) {
    return GITHUB_COMMENT_SKIP_REASONS.pullRequestNotSynced;
  }
  if (!parseRepositoryUrl(pr.project.repositoryUrl)) return GITHUB_COMMENT_SKIP_REASONS.noRepository;
  return null;
}

export async function syncReviewCommentToGithub(commentId: string): Promise<GithubCommentSyncOutcome> {
  if (!getGithubConfig()) return { result: "skipped", reason: GITHUB_COMMENT_SKIP_REASONS.disabled };
  const lockKey = `comment:${commentId}`;
  if (inFlight.has(lockKey)) return { result: "skipped", reason: GITHUB_COMMENT_SKIP_REASONS.running };
  inFlight.add(lockKey);
  try {
    const comment = await db.reviewComment.findUnique({
      where: { id: commentId },
      select: {
        comment: true,
        severity: true,
        githubCommentId: true,
        githubSyncStatus: true,
        category: { select: { name: true } },
        reviewer: { select: { name: true } },
        pullRequest: {
          select: {
            githubSyncStatus: true,
            githubPrNumber: true,
            project: { select: { repositoryUrl: true } },
          },
        },
      },
    });
    if (!comment) return { result: "skipped", reason: "Review comment was not found." };
    const reason = getCommentGithubSkipReason(comment);
    const repository = parseRepositoryUrl(comment.pullRequest.project.repositoryUrl);
    const pullNumber = comment.pullRequest.githubPrNumber;
    if (reason || !repository || pullNumber === null) {
      return { result: "skipped", reason: reason ?? GITHUB_COMMENT_SKIP_REASONS.pullRequestNotSynced };
    }

    const github = await createGithubPullRequestComment({
      ...repository,
      pullNumber,
      body: formatGithubComment({
        severity: comment.severity,
        categoryName: comment.category.name,
        reviewerName: comment.reviewer.name,
        comment: comment.comment,
      }),
    });

    if (github.ok) {
      // `githubCommentId: null` in the filter: never replace an earlier link
      await db.reviewComment.updateMany({
        where: { id: commentId, githubCommentId: null },
        data: {
          githubSyncStatus: "SYNCED",
          githubCommentId: github.id,
          githubCommentUrl: github.url,
          githubSyncError: null,
          githubSyncedAt: new Date(),
        },
      });
      return { result: "synced", url: github.url };
    }

    await db.reviewComment.updateMany({
      where: { id: commentId, githubSyncStatus: { not: "SYNCED" } },
      data: { githubSyncStatus: "FAILED", githubSyncError: github.message },
    });
    return { result: "failed", message: github.message };
  } catch (error) {
    console.error("GitHub comment sync failed unexpectedly:", error instanceof Error ? error.name : "unknown error");
    return { result: "failed", message: SAVE_FAILED };
  } finally {
    inFlight.delete(lockKey);
  }
}
