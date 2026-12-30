import "server-only";
import { getGithubConfig } from "@/lib/github-config";

/**
 * Minimal GitHub REST client (built-in fetch, no SDK): "create a pull request"
 * and "comment on a pull request". Both go through postToGithub() below.
 * Every failure becomes a short, user-safe message. The token and raw response
 * bodies never appear in a returned message.
 */

const GITHUB_API = "https://api.github.com";
const TIMEOUT_MS = 10_000;
const MAX_MESSAGE_LENGTH = 200;

export const GITHUB_MESSAGES = {
  notConfigured: "GitHub sync is not configured.",
  badToken: "GitHub token is invalid or expired",
  noAccess: "Token has no access to this repository (needs Pull requests: Read and write)",
  rejected: "GitHub rejected the pull request",
  unreachable: "Could not reach GitHub",
  serverError: "GitHub had a problem. Try again later.",
  unexpected: "Unexpected response from GitHub",
} as const;

// Same rules as the project form (owner: GitHub username rules; repo: letters, digits, . _ -).
const REPOSITORY_URL =
  /^https:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/i;

export type RepositoryRef = { owner: string; repo: string };

/** `https://github.com/owner/repo` (optional trailing "/" or ".git") -> { owner, repo }, else null. */
export function parseRepositoryUrl(url: string | null | undefined): RepositoryRef | null {
  const match = url?.trim().match(REPOSITORY_URL);
  if (!match) return null;
  const [, owner, repo] = match;
  if (!owner || !repo || repo === "." || repo === "..") return null;
  return { owner, repo };
}

/** The description (if any) plus a final attribution line. Never includes emails. */
export function buildGithubPullRequestBody(description: string | null, developerName: string): string {
  const footer = `Created from DevGrowth by ${developerName}`;
  const text = description?.trim();
  return text ? `${text}\n\n---\n${footer}` : footer;
}

export type CreateGithubPullRequestInput = RepositoryRef & {
  title: string;
  body: string;
  /** source branch */
  head: string;
  /** target branch */
  base: string;
};

export type CreateGithubPullRequestResult =
  | { ok: true; number: number; url: string }
  | { ok: false; message: string };

export async function createGithubPullRequest(
  input: CreateGithubPullRequestInput
): Promise<CreateGithubPullRequestResult> {
  const { owner, repo, title, body, head, base } = input;
  const response = await postToGithub(`${repoPath({ owner, repo })}/pulls`, { title, body, head, base }, {
    notFound: GITHUB_MESSAGES.noAccess,
    validation: (payload) => validationMessage(payload, head, base),
    rejected: GITHUB_MESSAGES.rejected,
  });
  if (!response.ok) return response;

  const number = readField(response.payload, "number");
  const url = readField(response.payload, "html_url");
  if (typeof number === "number" && Number.isInteger(number) && typeof url === "string" && isGithubUrl(url)) {
    return { ok: true, number, url };
  }
  return { ok: false, message: GITHUB_MESSAGES.unexpected };
}

// ---------- Pull request comments ----------

export const GITHUB_COMMENT_MESSAGES = {
  prNotFound: "GitHub pull request not found, or the token has no access to this repository",
  rejected: "GitHub rejected the comment",
} as const;

export type CreateGithubPullRequestCommentInput = RepositoryRef & {
  /** The GitHub PR number (not DevGrowth's own number). */
  pullNumber: number;
  body: string;
};

export type CreateGithubPullRequestCommentResult =
  | { ok: true; id: string; url: string }
  | { ok: false; message: string };

/**
 * Posts a conversation comment on a GitHub PR. GitHub treats these as issue
 * comments: POST /repos/{owner}/{repo}/issues/{number}/comments.
 * The id is returned as a string: GitHub comment ids can exceed 32 bits.
 */
export async function createGithubPullRequestComment(
  input: CreateGithubPullRequestCommentInput
): Promise<CreateGithubPullRequestCommentResult> {
  const { owner, repo, pullNumber, body } = input;
  if (!Number.isSafeInteger(pullNumber) || pullNumber < 1) {
    return { ok: false, message: GITHUB_COMMENT_MESSAGES.prNotFound };
  }
  const response = await postToGithub(`${repoPath({ owner, repo })}/issues/${pullNumber}/comments`, { body }, {
    notFound: GITHUB_COMMENT_MESSAGES.prNotFound,
    validation: () => GITHUB_COMMENT_MESSAGES.rejected,
    rejected: GITHUB_COMMENT_MESSAGES.rejected,
  });
  if (!response.ok) return response;

  const id = readField(response.payload, "id");
  const url = readField(response.payload, "html_url");
  if (typeof id === "number" && Number.isSafeInteger(id) && typeof url === "string" && isGithubUrl(url)) {
    return { ok: true, id: String(id), url };
  }
  return { ok: false, message: GITHUB_MESSAGES.unexpected };
}

/** Severity label in the GitHub comment, e.g. "[HIGH]". */
export type GithubCommentSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

/**
 * The markdown posted to GitHub for a DevGrowth review comment:
 *
 *   **[HIGH] Security** - review comment from Riley Reviewer (via DevGrowth)
 *
 *   > the comment text, every line quoted
 *
 * The reviewer's text is quoted line by line, so it cannot pass itself off as
 * the header; "<" is escaped (no raw HTML); and "@" mentions are neutralised so
 * the text can never ping GitHub users or teams. No emails, no internal ids.
 */
export function formatGithubComment(input: {
  severity: GithubCommentSeverity;
  categoryName: string;
  reviewerName: string;
  comment: string;
}): string {
  const header = `**[${input.severity}] ${escapeInline(input.categoryName)}** - review comment from ${escapeInline(
    input.reviewerName
  )} (via DevGrowth)`;
  const quoted = input.comment
    .trim()
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => (line.trim() ? `> ${neutraliseMentions(line).replace(/</g, "&lt;")}` : ">"))
    .join("\n");
  return `${header}\n\n${quoted}`;
}

/** "@name" -> "@\u200Bname": shown the same, but GitHub does not treat it as a mention. */
function neutraliseMentions(text: string): string {
  return text.replace(/@(?=[A-Za-z0-9_-])/g, "@\u200B");
}

/** For short single-line values in the header: escape markdown and neutralise mentions. */
function escapeInline(text: string): string {
  return neutraliseMentions(text.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>#|~]/g, "\\$&"));
}

// ---------- Shared request handling ----------

type GithubErrorMessages = {
  /** 404: depends on what was requested */
  notFound: string;
  /** 422: GitHub's validation errors */
  validation: (payload: unknown) => string;
  /** any other 4xx */
  rejected: string;
};

type GithubPostResult = { ok: true; payload: unknown } | { ok: false; message: string };

function repoPath({ owner, repo }: RepositoryRef): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

/**
 * POST to the GitHub API with the token, API version and a 10 s timeout.
 * Every failure becomes a short, user-safe message (never the token or a raw body).
 */
async function postToGithub(path: string, body: unknown, messages: GithubErrorMessages): Promise<GithubPostResult> {
  const config = getGithubConfig();
  if (!config) return { ok: false, message: GITHUB_MESSAGES.notConfigured };

  let response: Response;
  try {
    response = await fetch(`${GITHUB_API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    // network failure, DNS, or the 10 s timeout (AbortSignal.timeout -> TimeoutError)
    return { ok: false, message: GITHUB_MESSAGES.unreachable };
  }

  const payload: unknown = await response.json().catch(() => null);
  if (response.ok) return { ok: true, payload };
  return { ok: false, message: redact(errorMessage(response.status, payload, messages), config.token) };
}

function errorMessage(status: number, payload: unknown, messages: GithubErrorMessages): string {
  if (status === 401) return GITHUB_MESSAGES.badToken;
  if (status === 403) return GITHUB_MESSAGES.noAccess;
  if (status === 404) return messages.notFound;
  if (status === 422) return messages.validation(payload);
  return status >= 500 ? GITHUB_MESSAGES.serverError : messages.rejected;
}

/**
 * GitHub answers 422 with { message: "Validation Failed", errors: [...] }.
 * Only these known cases are passed on; anything else gets a generic message.
 *   { message: "No commits between main and feature/x" }
 *   { message: "A pull request already exists for owner:feature/x." }
 *   { field: "head" | "base", code: "invalid" }   -> the branch does not exist
 */
function validationMessage(payload: unknown, head: string, base: string): string {
  const errors = readField(payload, "errors");
  if (Array.isArray(errors)) {
    for (const error of errors) {
      const message = readField(error, "message");
      if (typeof message === "string" && /^(No commits between|A pull request already exists)/i.test(message)) {
        return message.slice(0, MAX_MESSAGE_LENGTH);
      }
      const field = readField(error, "field");
      if (readField(error, "code") === "invalid" && (field === "head" || field === "base")) {
        return `Branch "${field === "head" ? head : base}" does not exist on GitHub`;
      }
    }
  }
  return GITHUB_MESSAGES.rejected;
}

function readField(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

function isGithubUrl(url: string): boolean {
  return /^https:\/\/github\.com\//.test(url);
}

/** Belt and braces: a message must never contain the token. */
function redact(message: string, token: string): string {
  return token ? message.split(token).join("[redacted]") : message;
}
