import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { addMember, makeProject, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import {
  BRANCH_NAME_ERROR,
  createPullRequestSchema,
  SAME_BRANCH_ERROR,
} from "@/validations/pull-request.schema";
import {
  getPullRequestDetails,
  listPullRequestFormOptions,
  listPullRequests,
  updatePullRequest,
} from "@/services/pull-request.service";
import { createPullRequestAction } from "@/actions/pull-request.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const base = { projectId: "p", developerId: "d", title: "Add login" };
const errorsFor = (input: Record<string, unknown>) => {
  const result = createPullRequestSchema.safeParse({ ...base, ...input });
  return result.success ? {} : (z.flattenError(result.error).fieldErrors as Record<string, string[]>);
};

describe("branch validation", () => {
  it("accepts typical branch names and trims them (case is kept)", () => {
    const parsed = createPullRequestSchema.parse({
      ...base,
      sourceBranch: "  feature/Login-v2.1_fix ",
      targetBranch: "main",
    });
    expect(parsed).toMatchObject({ sourceBranch: "feature/Login-v2.1_fix", targetBranch: "main", reviewerId: null });
  });

  it("both branches are required, with clear messages", () => {
    expect(errorsFor({})).toMatchObject({
      sourceBranch: ["From Branch is required."],
      targetBranch: ["To Branch is required."],
    });
    expect(errorsFor({ sourceBranch: "  ", targetBranch: "" })).toMatchObject({
      sourceBranch: ["From Branch is required."],
      targetBranch: ["To Branch is required."],
    });
  });

  it("rejects the same branch as From and To (on the To field)", () => {
    expect(errorsFor({ sourceBranch: "main", targetBranch: " main " })).toEqual({ targetBranch: [SAME_BRANCH_ERROR] });
  });

  it("reports the same-branch error even while other fields are still invalid", () => {
    expect(errorsFor({ title: "", sourceBranch: "dev", targetBranch: "dev" })).toMatchObject({
      title: ["Title is required."],
      targetBranch: [SAME_BRANCH_ERROR],
    });
  });

  it("branch names differing only in case are different branches in git", () => {
    expect(errorsFor({ sourceBranch: "Main", targetBranch: "main" })).toEqual({});
  });

  it("rejects names git would not accept", () => {
    for (const bad of [
      "feature login",
      "feature..login",
      "feature//login",
      "-feature",
      "/feature",
      ".hidden",
      "feature/",
      "feature.",
      "feature.lock",
      "feat~1",
      "feat^",
      "feat:x",
      "feat?",
      "feat*",
      "feat[1]",
      "feat\\x",
      "feat@{1}",
      "@",
    ]) {
      expect(errorsFor({ sourceBranch: bad, targetBranch: "main" }).sourceBranch, bad).toEqual([BRANCH_NAME_ERROR]);
    }
  });

  it("rejects branch names longer than 255 characters", () => {
    expect(errorsFor({ sourceBranch: "a".repeat(256), targetBranch: "main" }).sourceBranch).toEqual([
      "From Branch must be 255 characters or fewer.",
    ]);
  });
});

/** Two projects with different repos and reviewers; `dev` is in both, `outsider` in neither. */
async function makeTwoProjects() {
  const admin = await makeUser("ADMIN");
  const dev = await makeUser("DEVELOPER", "Dana");
  const outsiderDev = await makeUser("DEVELOPER", "Omar");
  const pulseReviewer = await makeUser("REVIEWER", "Riley");
  const growthReviewer = await makeUser("REVIEWER", "Gail");
  const unassignedReviewer = await makeUser("REVIEWER", "Una");
  const pulse = await db.project.create({ data: { name: "BuildPulse", repositoryUrl: "https://github.com/company/buildpulse" } });
  const growth = await db.project.create({ data: { name: "DevGrowth", repositoryUrl: "https://github.com/company/devgrowth" } });
  const notMine = await db.project.create({ data: { name: "APITrace", repositoryUrl: "https://github.com/company/apitrace" } });
  await addMember(pulse.id, dev.id);
  await addMember(growth.id, dev.id);
  await addMember(pulse.id, pulseReviewer.id);
  await addMember(growth.id, growthReviewer.id);
  await addMember(notMine.id, outsiderDev.id);
  await addMember(notMine.id, unassignedReviewer.id);
  return { admin, dev, outsiderDev, pulseReviewer, growthReviewer, unassignedReviewer, pulse, growth, notMine };
}

describe("New PR form options", () => {
  it("(1) a developer sees only their assigned projects", async () => {
    const w = await makeTwoProjects();
    expect((await listPullRequestFormOptions(w.dev)).map((p) => p.name)).toEqual(["BuildPulse", "DevGrowth"]);
    expect((await listPullRequestFormOptions(w.outsiderDev)).map((p) => p.name)).toEqual(["APITrace"]);
  });

  it("(2, 3, 9) each project option carries its own repository, never another project's", async () => {
    const w = await makeTwoProjects();
    const options = await listPullRequestFormOptions(w.dev);
    expect(options.map((p) => [p.name, p.repositoryUrl])).toEqual([
      ["BuildPulse", "https://github.com/company/buildpulse"],
      ["DevGrowth", "https://github.com/company/devgrowth"],
    ]);
    expect(JSON.stringify(options)).not.toContain("apitrace");
  });

  it("(6) only the selected project's reviewers are offered; never developers or other projects' reviewers", async () => {
    const w = await makeTwoProjects();
    const options = await listPullRequestFormOptions(w.dev);
    const reviewersOf = (name: string) => options.find((p) => p.name === name)?.reviewers.map((r) => r.name);
    expect(reviewersOf("BuildPulse")).toEqual(["Riley"]);
    expect(reviewersOf("DevGrowth")).toEqual(["Gail"]);
    expect(JSON.stringify(options)).not.toContain("Una");
  });

  it("a project with no reviewer offers an empty list", async () => {
    const dev = await makeUser("DEVELOPER");
    const project = await makeProject("Lonely");
    await addMember(project.id, dev.id);
    expect((await listPullRequestFormOptions(dev))[0]?.reviewers).toEqual([]);
  });

  it("a developer still only gets themself as developer; admins get every developer member", async () => {
    const w = await makeTwoProjects();
    const other = await makeUser("DEVELOPER", "Zed");
    await addMember(w.pulse.id, other.id);
    expect((await listPullRequestFormOptions(w.dev)).find((p) => p.name === "BuildPulse")?.developers.map((d) => d.name)).toEqual(["Dana"]);
    expect((await listPullRequestFormOptions(w.admin)).find((p) => p.name === "BuildPulse")?.developers.map((d) => d.name)).toEqual(["Dana", "Zed"]);
  });
});

describe("creating a PR with branches and a reviewer", () => {
  it("(4, 7) saves project, developer, reviewer and branches; details show the right repository", async () => {
    const w = await makeTwoProjects();
    setActor(w.dev);
    const result = await createPullRequestAction({
      projectId: w.pulse.id,
      developerId: w.dev.id,
      title: "Login page",
      description: "Adds the login form",
      sourceBranch: "feature/login",
      targetBranch: "main",
      reviewerId: w.pulseReviewer.id,
    });
    expect(result.success).toBe(true);
    if (!result.success) return;

    const row = await db.pullRequest.findUniqueOrThrow({ where: { id: result.data.id } });
    expect(row).toMatchObject({
      projectId: w.pulse.id,
      developerId: w.dev.id,
      reviewerId: w.pulseReviewer.id,
      sourceBranch: "feature/login",
      targetBranch: "main",
      status: "OPEN",
    });

    const details = await getPullRequestDetails(w.dev, result.data.id);
    expect(details).toMatchObject({
      title: "Login page",
      description: "Adds the login form",
      sourceBranch: "feature/login",
      targetBranch: "main",
      status: "OPEN",
      project: { name: "BuildPulse", repositoryUrl: "https://github.com/company/buildpulse" },
      developer: { name: "Dana" },
      reviewer: { name: "Riley" },
    });
    // the assigned reviewer can open it (existing project-membership rule)
    await expect(getPullRequestDetails(w.pulseReviewer, result.data.id)).resolves.toMatchObject({ id: result.data.id });
  });

  it("the reviewer is optional", async () => {
    const w = await makeTwoProjects();
    setActor(w.dev);
    const result = await createPullRequestAction({
      projectId: w.growth.id,
      developerId: w.dev.id,
      title: "No reviewer yet",
      sourceBranch: "fix/typo",
      targetBranch: "develop",
      reviewerId: "",
    });
    expect(result.success && result.data.reviewer).toBeNull();
  });

  it("(5) the server rejects identical From and To branches", async () => {
    const w = await makeTwoProjects();
    setActor(w.dev);
    const result = await createPullRequestAction({
      projectId: w.pulse.id,
      developerId: w.dev.id,
      title: "Same",
      sourceBranch: "main",
      targetBranch: "main",
    });
    expect(result).toEqual({
      success: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: { targetBranch: [SAME_BRANCH_ERROR] },
    });
    expect(await db.pullRequest.count()).toBe(0);
  });

  it("(6) a developer cannot assign a reviewer from another project, a non-reviewer or an unknown user", async () => {
    const w = await makeTwoProjects();
    setActor(w.dev);
    for (const reviewerId of [w.growthReviewer.id, w.unassignedReviewer.id, w.dev.id, w.admin.id, "missing"]) {
      const result = await createPullRequestAction({
        projectId: w.pulse.id,
        developerId: w.dev.id,
        title: "Sneaky",
        sourceBranch: "feature/x",
        targetBranch: "main",
        reviewerId,
      });
      expect(result, reviewerId).toEqual({
        success: false,
        error: "Choose a reviewer who is assigned to this project.",
        fieldErrors: { reviewerId: ["Choose a reviewer who is assigned to this project."] },
      });
    }
    expect(await db.pullRequest.count()).toBe(0);
  });

  it("a reviewer still cannot create pull requests (existing rule)", async () => {
    const w = await makeTwoProjects();
    setActor(w.pulseReviewer);
    await expect(
      createPullRequestAction({ projectId: w.pulse.id, developerId: w.dev.id, title: "X", sourceBranch: "a", targetBranch: "b" })
    ).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("deleting the assigned reviewer keeps the PR, now unassigned", async () => {
    const w = await makeTwoProjects();
    setActor(w.dev);
    const result = await createPullRequestAction({
      projectId: w.pulse.id, developerId: w.dev.id, title: "T", sourceBranch: "a", targetBranch: "b", reviewerId: w.pulseReviewer.id,
    });
    if (!result.success) throw new Error(result.error);
    await db.user.delete({ where: { id: w.pulseReviewer.id } });
    expect((await getPullRequestDetails(w.dev, result.data.id)).reviewer).toBeNull();
  });
});

describe("(8) existing pull requests without branch information", () => {
  it("still list, open and edit, with branches and reviewer empty", async () => {
    const { admin, dev, reviewer, project } = await makeWorld();
    const old = await makePullRequest(project.id, dev.id, { title: "Legacy PR" }); // created directly, no branches

    const [listed] = await listPullRequests(admin);
    expect(listed).toMatchObject({ title: "Legacy PR", sourceBranch: null, targetBranch: null, reviewer: null });
    await expect(getPullRequestDetails(reviewer, old.id)).resolves.toMatchObject({ sourceBranch: null, reviewer: null });

    const edited = await updatePullRequest(dev, { id: old.id, title: "Legacy PR (edited)", description: null, status: "IN_REVIEW" });
    expect(edited).toMatchObject({ title: "Legacy PR (edited)", status: "IN_REVIEW", sourceBranch: null, targetBranch: null });
  });
});
