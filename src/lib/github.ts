import "server-only";
import { getGithubConfig } from "@/lib/github-config";

/**
 * Minimal GitHub REST client (built-in fetch, no SDK): only "create a pull request".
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
  const config = getGithubConfig();
  if (!config) return { ok: false, message: GITHUB_MESSAGES.notConfigured };
  const { owner, repo, title, body, head, base } = input;

  let response: Response;
  try {
    response = await fetch(
      `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, body, head, base }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      }
    );
  } catch {
    // network failure, DNS, or the 10 s timeout (AbortSignal.timeout -> TimeoutError)
    return { ok: false, message: GITHUB_MESSAGES.unreachable };
  }

  const payload: unknown = await response.json().catch(() => null);

  if (response.ok) {
    const number = readField(payload, "number");
    const url = readField(payload, "html_url");
    if (typeof number === "number" && Number.isInteger(number) && typeof url === "string" && isGithubUrl(url)) {
      return { ok: true, number, url };
    }
    return { ok: false, message: GITHUB_MESSAGES.unexpected };
  }

  const fail = (message: string) => ({ ok: false as const, message: redact(message, config.token) });
  switch (response.status) {
    case 401:
      return fail(GITHUB_MESSAGES.badToken);
    case 403:
    case 404:
      return fail(GITHUB_MESSAGES.noAccess);
    case 422:
      return fail(validationMessage(payload, head, base));
    default:
      return fail(response.status >= 500 ? GITHUB_MESSAGES.serverError : GITHUB_MESSAGES.rejected);
  }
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
