import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { revalidatePath } from "next/cache";
import { setActor } from "./helpers/mock-guards";
import { makeComment, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { createProjectAction } from "@/actions/project.actions";
import { resolveReviewCommentAction } from "@/actions/review-comment.actions";

const revalidated = () => vi.mocked(revalidatePath).mock.calls.map(([path]) => path);

beforeEach(async () => {
  await resetDb();
  setActor(null);
  vi.mocked(revalidatePath).mockClear();
});

describe("revalidatePath after mutations", () => {
  it("revalidates the project pages in every role area after a successful create", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createProjectAction({ name: "Atlas" });
    if (!result.success) throw new Error(result.error);
    expect(revalidated()).toEqual(
      expect.arrayContaining([
        "/admin/projects",
        `/admin/projects/${result.data.id}`,
        "/developer/projects",
        "/reviewer/projects",
      ])
    );
  });

  it("does not revalidate when the action fails", async () => {
    setActor(await makeUser("ADMIN"));
    await createProjectAction({ name: "" });
    expect(revalidated()).toEqual([]);
  });

  it("revalidates the PR detail and feedback pages after a comment status change", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr = await makePullRequest(project.id, dev.id);
    const comment = await makeComment(pr.id, reviewer.id, category.id);
    setActor(reviewer);
    expect((await resolveReviewCommentAction({ id: comment.id })).success).toBe(true);
    expect(revalidated()).toEqual(
      expect.arrayContaining([`/reviewer/pull-requests/${pr.id}`, "/developer/feedback", "/admin/review-feedback"])
    );
  });
});
