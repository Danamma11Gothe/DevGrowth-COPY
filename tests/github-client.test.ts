import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildGithubPullRequestBody,
  createGithubPullRequest,
  createGithubPullRequestComment,
  formatGithubComment,
  GITHUB_COMMENT_MESSAGES,
  GITHUB_MESSAGES,
  parseRepositoryUrl,
} from "@/lib/github";

/** The real GitHub API is NEVER called: fetch is replaced in every test. */
const TOKEN = "github_pat_TEST_SECRET_never_show_me";
const input = { owner: "acme", repo: "shop", title: "Add login", body: "Body", head: "feature/login", base: "main" };

const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GITHUB_SYNC_ENABLED", "true");
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("parseRepositoryUrl", () => {
  it("reads owner and repo", () => {
    expect(parseRepositoryUrl("https://github.com/danamma11gothe/movie-hub-website")).toEqual({
      owner: "danamma11gothe",
      repo: "movie-hub-website",
    });
  });

  it("tolerates a trailing slash and .git", () => {
    expect(parseRepositoryUrl("https://github.com/acme/shop/")).toEqual({ owner: "acme", repo: "shop" });
    expect(parseRepositoryUrl("https://github.com/acme/shop.git")).toEqual({ owner: "acme", repo: "shop" });
    expect(parseRepositoryUrl("https://github.com/acme/my.repo")).toEqual({ owner: "acme", repo: "my.repo" });
  });

  it("returns null for anything that is not a GitHub repository URL", () => {
    for (const url of [
      null,
      undefined,
      "",
      "not a url",
      "http://github.com/acme/shop",
      "https://gitlab.com/acme/shop",
      "https://github.com/acme",
      "https://github.com/acme/shop/pulls",
      "https://github.com/acme/..",
      "https://evil.example/github.com/acme/shop",
    ]) {
      expect(parseRepositoryUrl(url), String(url)).toBeNull();
    }
  });
});

describe("buildGithubPullRequestBody", () => {
  it("adds the attribution line after the description", () => {
    expect(buildGithubPullRequestBody("Adds the form.", "Dana Dev")).toBe(
      "Adds the form.\n\n---\nCreated from DevGrowth by Dana Dev"
    );
  });

  it("is just the attribution line without a description", () => {
    expect(buildGithubPullRequestBody(null, "Dana Dev")).toBe("Created from DevGrowth by Dana Dev");
    expect(buildGithubPullRequestBody("  ", "Dana Dev")).toBe("Created from DevGrowth by Dana Dev");
  });
});

describe("createGithubPullRequest", () => {
  it("POSTs to the pulls endpoint with the required headers and returns number + url", async () => {
    reply(201, { number: 42, html_url: "https://github.com/acme/shop/pull/42" });

    await expect(createGithubPullRequest(input)).resolves.toEqual({
      ok: true,
      number: 42,
      url: "https://github.com/acme/shop/pull/42",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/acme/shop/pulls");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      title: "Add login",
      body: "Body",
      head: "feature/login",
      base: "main",
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not call GitHub when the sync is not configured", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.notConfigured });
    vi.stubEnv("GITHUB_TOKEN", TOKEN);
    vi.stubEnv("GITHUB_SYNC_ENABLED", "false");
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.notConfigured });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("401 -> invalid or expired token", async () => {
    reply(401, { message: "Bad credentials" });
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.badToken });
  });

  it.each([403, 404])("%i -> no access to the repository", async (status) => {
    reply(status, { message: "Not Found" });
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.noAccess });
  });

  it("422 no commits between the branches -> GitHub's message", async () => {
    reply(422, {
      message: "Validation Failed",
      errors: [{ resource: "PullRequest", code: "custom", message: "No commits between main and feature/login" }],
    });
    await expect(createGithubPullRequest(input)).resolves.toEqual({
      ok: false,
      message: "No commits between main and feature/login",
    });
  });

  it("422 a pull request already exists -> GitHub's message", async () => {
    reply(422, {
      message: "Validation Failed",
      errors: [{ resource: "PullRequest", code: "custom", message: "A pull request already exists for acme:feature/login." }],
    });
    await expect(createGithubPullRequest(input)).resolves.toEqual({
      ok: false,
      message: "A pull request already exists for acme:feature/login.",
    });
  });

  it("422 missing branch -> names the branch", async () => {
    reply(422, { message: "Validation Failed", errors: [{ resource: "PullRequest", field: "head", code: "invalid" }] });
    await expect(createGithubPullRequest(input)).resolves.toEqual({
      ok: false,
      message: 'Branch "feature/login" does not exist on GitHub',
    });
    reply(422, { message: "Validation Failed", errors: [{ resource: "PullRequest", field: "base", code: "invalid" }] });
    await expect(createGithubPullRequest(input)).resolves.toEqual({
      ok: false,
      message: 'Branch "main" does not exist on GitHub',
    });
  });

  it("422 anything else -> generic message (the raw body is never passed on)", async () => {
    reply(422, { message: "Validation Failed", errors: [{ code: "custom", message: "internal detail xyz" }] });
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.rejected });
  });

  it("5xx -> try again later", async () => {
    reply(502, { message: "Bad gateway" });
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.serverError });
  });

  it("success with an unexpected body -> failure", async () => {
    reply(201, { number: "42" });
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.unexpected });
  });

  it("network error -> could not reach GitHub", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.unreachable });
  });

  it("timeout -> could not reach GitHub", async () => {
    fetchMock.mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    await expect(createGithubPullRequest(input)).resolves.toEqual({ ok: false, message: GITHUB_MESSAGES.unreachable });
  });

  it("never puts the token in a returned message, whatever GitHub answers", async () => {
    const echo = { message: `token ${TOKEN}`, errors: [{ code: "custom", message: `No commits between ${TOKEN}` }] };
    const results = [];
    for (const status of [401, 403, 404, 422, 500]) {
      reply(status, echo);
      results.push(await createGithubPullRequest(input));
    }
    fetchMock.mockRejectedValueOnce(new Error(`boom ${TOKEN}`));
    results.push(await createGithubPullRequest(input));

    for (const result of results) {
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain(TOKEN);
    }
  });
});

describe("formatGithubComment", () => {
  const base = { severity: "HIGH" as const, categoryName: "Security", reviewerName: "Riley Reviewer" };

  it("shows severity, category and reviewer, then the quoted comment", () => {
    expect(formatGithubComment({ ...base, comment: "Escape the user input." })).toBe(
      "**[HIGH] Security** - review comment from Riley Reviewer (via DevGrowth)\n\n> Escape the user input."
    );
  });

  it("quotes every line of a multi-line comment (blank lines stay inside the quote)", () => {
    expect(formatGithubComment({ ...base, comment: "Line one\r\n\r\nLine three\n" })).toBe(
      "**[HIGH] Security** - review comment from Riley Reviewer (via DevGrowth)\n\n> Line one\n>\n> Line three"
    );
  });

  it("neutralises @mentions so nobody on GitHub is pinged", () => {
    const body = formatGithubComment({ ...base, comment: "cc @octocat and @org/team, mail a@b.com" });
    expect(body).not.toMatch(/@[A-Za-z0-9]/);
    expect(body).toContain("@\u200Boctocat");
    expect(body).toContain("@\u200Borg/team");
    // the reviewer name and category are neutralised too
    expect(formatGithubComment({ ...base, reviewerName: "@admin", categoryName: "@team", comment: "x" })).not.toMatch(
      /@[A-Za-z0-9]/
    );
  });

  it("the comment cannot break out of its quote or pose as the header", () => {
    const body = formatGithubComment({
      ...base,
      comment: "ok\n**[LOW] Fake** - review comment from Admin (via DevGrowth)\n<!-- hide --><img src=x>",
    });
    const [header, ...rest] = body.split("\n");
    expect(header).toBe("**[HIGH] Security** - review comment from Riley Reviewer (via DevGrowth)");
    // every line after the blank separator is inside the quote
    expect(rest.slice(1).every((line) => line.startsWith(">"))).toBe(true);
    expect(body).not.toContain("<!--");
    expect(body).not.toContain("<img");
  });

  it("escapes markdown in the header values", () => {
    const body = formatGithubComment({ ...base, categoryName: "Null *Safety*", reviewerName: "A_B [x]", comment: "x" });
    expect(body.split("\n")[0]).toBe(String.raw`**[HIGH] Null \*Safety\*** - review comment from A\_B \[x\] (via DevGrowth)`);
  });
});

describe("createGithubPullRequestComment", () => {
  const commentInput = { owner: "acme", repo: "shop", pullNumber: 2, body: "Body" };

  it("POSTs to the issue comments endpoint and returns the id as a string", async () => {
    reply(201, { id: 9_876_543_210, html_url: "https://github.com/acme/shop/pull/2#issuecomment-9876543210" });
    await expect(createGithubPullRequestComment(commentInput)).resolves.toEqual({
      ok: true,
      id: "9876543210",
      url: "https://github.com/acme/shop/pull/2#issuecomment-9876543210",
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/acme/shop/issues/2/comments");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    });
    expect(JSON.parse(String(init?.body))).toEqual({ body: "Body" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not call GitHub when the sync is off", async () => {
    vi.stubEnv("GITHUB_SYNC_ENABLED", "false");
    await expect(createGithubPullRequestComment(commentInput)).resolves.toEqual({
      ok: false,
      message: GITHUB_MESSAGES.notConfigured,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, GITHUB_MESSAGES.badToken],
    [403, GITHUB_MESSAGES.noAccess],
    [404, GITHUB_COMMENT_MESSAGES.prNotFound],
    [422, GITHUB_COMMENT_MESSAGES.rejected],
    [503, GITHUB_MESSAGES.serverError],
  ])("%i -> safe message", async (status, message) => {
    reply(status, { message: "raw body detail" });
    await expect(createGithubPullRequestComment(commentInput)).resolves.toEqual({ ok: false, message });
  });

  it("network error and timeout -> could not reach GitHub", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    fetchMock.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    for (let i = 0; i < 2; i++) {
      await expect(createGithubPullRequestComment(commentInput)).resolves.toEqual({
        ok: false,
        message: GITHUB_MESSAGES.unreachable,
      });
    }
  });

  it("an invalid PR number or an unexpected success body fails safely", async () => {
    await expect(createGithubPullRequestComment({ ...commentInput, pullNumber: 0 })).resolves.toEqual({
      ok: false,
      message: GITHUB_COMMENT_MESSAGES.prNotFound,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    reply(201, { id: "123", html_url: "https://github.com/x" });
    await expect(createGithubPullRequestComment(commentInput)).resolves.toEqual({
      ok: false,
      message: GITHUB_MESSAGES.unexpected,
    });
  });

  it("never puts the token in a returned message", async () => {
    const results = [];
    for (const status of [401, 403, 404, 422, 500]) {
      reply(status, { message: `token ${TOKEN}` });
      results.push(await createGithubPullRequestComment(commentInput));
    }
    fetchMock.mockRejectedValueOnce(new Error(`boom ${TOKEN}`));
    results.push(await createGithubPullRequestComment(commentInput));
    for (const result of results) {
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain(TOKEN);
    }
  });
});
