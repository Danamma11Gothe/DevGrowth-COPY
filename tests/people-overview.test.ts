import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeCategory, makeComment, makeProject, makePullRequest, makeUser, resetDb } from "./helpers/db";
import { listDevelopersOverview, listReviewersOverview } from "@/services/developer.service";

beforeEach(resetDb);

/** devA in Alpha + Beta, devB in Alpha. reviewerA in Alpha only. */
async function world() {
  const admin = await makeUser("ADMIN");
  const reviewerA = await makeUser("REVIEWER", "Rita");
  const reviewerB = await makeUser("REVIEWER", "Rob");
  const devA = await makeUser("DEVELOPER", "Ann");
  const devB = await makeUser("DEVELOPER", "Ben");
  const alpha = await makeProject("Alpha");
  const beta = await makeProject("Beta");
  for (const [p, u] of [[alpha, reviewerA], [beta, reviewerB], [alpha, devA], [beta, devA], [alpha, devB]] as const) {
    await addMember(p.id, u.id);
  }
  const nullSafety = await makeCategory("Null Safety");
  const naming = await makeCategory("Naming");

  const a1 = await makePullRequest(alpha.id, devA.id);
  const b1 = await makePullRequest(beta.id, devA.id);
  await makeComment(a1.id, reviewerA.id, nullSafety.id);
  await makeComment(a1.id, reviewerA.id, naming.id);
  await makeComment(b1.id, reviewerB.id, nullSafety.id);
  await makeComment(b1.id, reviewerB.id, naming.id, { status: "NOT_APPLICABLE" });
  return { admin, reviewerA, reviewerB, devA, devB, alpha, beta };
}

describe("developers overview", () => {
  it("admin sees every developer with PR count, comment count and recurring categories", async () => {
    const w = await world();
    const rows = await listDevelopersOverview(w.admin);
    expect(rows.map((r) => r.name)).toEqual(["Ann", "Ben"]);
    const ann = rows[0]!;
    expect(ann).toMatchObject({ pullRequestCount: 2, reviewCommentCount: 4 });
    // Null Safety in 2 PRs -> recurring; Naming only counts 1 PR (the Beta one is N/A)
    expect(ann.recurringCategories).toEqual([
      expect.objectContaining({ categoryName: "Null Safety", distinctPullRequestCount: 2 }),
    ]);
    expect(rows[1]).toMatchObject({ pullRequestCount: 0, reviewCommentCount: 0, recurringCategories: [] });
  });

  it("a reviewer sees only developers in their projects, with counts from those projects only", async () => {
    const w = await world();
    const rows = await listDevelopersOverview(w.reviewerB); // Beta only
    expect(rows.map((r) => r.name)).toEqual(["Ann"]);
    expect(rows[0]).toMatchObject({ pullRequestCount: 1, reviewCommentCount: 2, recurringCategories: [] });
  });

  it("developers cannot list developers", async () => {
    const w = await world();
    await expect(listDevelopersOverview(w.devA)).rejects.toThrow("Developers cannot list other developers.");
  });

  it("never includes password hashes", async () => {
    const w = await world();
    expect(JSON.stringify(await listDevelopersOverview(w.admin))).not.toContain("passwordHash");
  });
});

describe("reviewers overview", () => {
  it("lists reviewers with their projects and comments written (admin only)", async () => {
    const w = await world();
    const rows = await listReviewersOverview(w.admin);
    expect(rows.map((r) => [r.name, r.projects.map((p) => p.name), r.commentsWritten])).toEqual([
      ["Rita", ["Alpha"], 2],
      ["Rob", ["Beta"], 2],
    ]);
    await expect(listReviewersOverview(w.reviewerA)).rejects.toThrow("Only admins can list reviewers.");
  });
});
