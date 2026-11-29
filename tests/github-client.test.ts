import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildGithubPullRequestBody,
  createGithubPullRequest,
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
