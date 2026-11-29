import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { addMember, makeProject, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { GITHUB_REPOSITORY_URL_ERROR } from "@/validations/common";
import { createProjectSchema } from "@/validations/project.schema";
import {
  addProjectMember,
  getProjectDetails,
  getProjectOverview,
  listProjectOverview,
  updateProject,
} from "@/services/project.service";
import {
  getPullRequestDetails,
  listPullRequestFormOptions,
  listPullRequests,
} from "@/services/pull-request.service";
import {
  addProjectMemberAction,
  createProjectAction,
  updateProjectAction,
} from "@/actions/project.actions";
import { createPullRequestAction } from "@/actions/pull-request.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const parseUrl = (repositoryUrl: unknown) =>
  createProjectSchema.safeParse({ name: "BuildPulse", repositoryUrl });

describe("GitHub repository URL validation", () => {
  it("accepts a GitHub repository URL", () => {
    const result = parseUrl("https://github.com/company/buildpulse");
    expect(result.success && result.data.repositoryUrl).toBe("https://github.com/company/buildpulse");
  });

  it("normalises whitespace, www., a trailing slash, .git and letter case", () => {
    for (const input of [
      "  https://github.com/company/buildpulse  ",
      "https://www.github.com/company/buildpulse",
      "https://github.com/company/buildpulse/",
      "https://github.com/company/buildpulse.git",
      "HTTPS://GITHUB.COM/company/buildpulse",
      "https://github.com/Company/BuildPulse", // GitHub names are case-insensitive
    ]) {
      const result = parseUrl(input);
      expect(result.success && result.data.repositoryUrl, input).toBe("https://github.com/company/buildpulse");
    }
  });

  it("keeps dots, underscores and hyphens in repository names", () => {
    const result = parseUrl("https://github.com/my-org/my_repo.v2");
    expect(result.success && result.data.repositoryUrl).toBe("https://github.com/my-org/my_repo.v2");
  });

  it("treats empty / missing as 'not connected' (null)", () => {
    for (const input of ["", "   ", null, undefined]) {
      const result = parseUrl(input);
      expect(result.success && result.data.repositoryUrl, String(input)).toBeNull();
    }
  });

  it("is idempotent, so the server can re-validate what the browser sent", () => {
    const first = createProjectSchema.parse({ name: "A", repositoryUrl: "https://github.com/a/b.git/" });
    expect(createProjectSchema.parse(first)).toEqual(first);
  });

  it("rejects anything that is not https://github.com/<owner>/<repository>", () => {
    for (const input of [
      "not a url",
      "github.com/company/buildpulse", // no scheme
      "http://github.com/company/buildpulse", // not https
      "https://gitlab.com/company/buildpulse",
      "https://github.com.evil.com/company/buildpulse",
      "https://evil.com/github.com/company/buildpulse",
      "https://github.com/company", // no repository
      "https://github.com/company/buildpulse/tree/main", // not the repository root
      "https://github.com/-company/buildpulse", // invalid owner
      "https://github.com/company/..",
      "javascript:alert(1)",
    ]) {
      const result = parseUrl(input);
      expect(result.success, input).toBe(false);
      expect(result.error?.issues[0]?.message, input).toBe(GITHUB_REPOSITORY_URL_ERROR);
    }
  });
});

describe("admin: create and edit a project's repository URL", () => {
  it("saves the repository URL with the new project", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createProjectAction({
      name: "BuildPulse",
      repositoryUrl: "https://github.com/company/buildpulse",
    });
    expect(result.success).toBe(true);
    const saved = await db.project.findUnique({ where: { name: "BuildPulse" } });
    expect(saved?.repositoryUrl).toBe("https://github.com/company/buildpulse");
  });

  it("returns a field error for an invalid URL and saves nothing", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createProjectAction({ name: "BuildPulse", repositoryUrl: "https://gitlab.com/a/b" });
    expect(result).toEqual({
      success: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: { repositoryUrl: [GITHUB_REPOSITORY_URL_ERROR] },
    });
    expect(await db.project.count()).toBe(0);
  });

  it("updates, changes and clears the repository URL on edit", async () => {
    const admin = await makeUser("ADMIN");
    setActor(admin);
    const project = await makeProject("DevGrowth"); // existing project, no URL

    let result = await updateProjectAction({
      id: project.id,
      name: "DevGrowth",
      repositoryUrl: "https://github.com/company/devgrowth",
    });
    expect(result.success && result.data.repositoryUrl).toBe("https://github.com/company/devgrowth");

    result = await updateProjectAction({
      id: project.id,
      name: "DevGrowth",
      repositoryUrl: "https://github.com/company/devgrowth-v2.git",
    });
    expect(result.success && result.data.repositoryUrl).toBe("https://github.com/company/devgrowth-v2");

    result = await updateProjectAction({ id: project.id, name: "DevGrowth", repositoryUrl: "" });
    expect(result.success && result.data.repositoryUrl).toBeNull();
  });

  it("rejects an invalid URL on edit and keeps the old one", async () => {
    setActor(await makeUser("ADMIN"));
    const project = await db.project.create({
      data: { name: "DevGrowth", repositoryUrl: "https://github.com/company/devgrowth" },
    });
    const result = await updateProjectAction({ id: project.id, name: "DevGrowth", repositoryUrl: "nope" });
    expect(result.success).toBe(false);
    expect((await db.project.findUnique({ where: { id: project.id } }))?.repositoryUrl).toBe(
      "https://github.com/company/devgrowth"
    );
  });

  it("developers and reviewers cannot change the repository URL", async () => {
    const { reviewer, dev, project } = await makeWorld();
    for (const actor of [dev, reviewer]) {
      setActor(actor);
      await expect(
        updateProjectAction({ id: project.id, name: project.name, repositoryUrl: "https://github.com/evil/repo" })
      ).rejects.toThrow(/NEXT_REDIRECT/);
    }
    expect((await db.project.findUnique({ where: { id: project.id } }))?.repositoryUrl).toBeNull();
  });
});

describe("each project has its own repository", () => {
  const BUILDPULSE = "https://github.com/company/buildpulse";
  const DEVGROWTH = "https://github.com/company/devgrowth";
  const APITRACE = "https://github.com/company/apitrace";

  it("stores a different repository against each project", async () => {
    setActor(await makeUser("ADMIN"));
    for (const [name, repositoryUrl] of [
      ["BuildPulse", BUILDPULSE],
      ["DevGrowth", DEVGROWTH],
      ["APITrace", APITRACE],
    ]) {
      expect((await createProjectAction({ name, repositoryUrl })).success, name).toBe(true);
    }
    const rows = await db.project.findMany({ select: { name: true, repositoryUrl: true }, orderBy: { name: "asc" } });
    expect(rows).toEqual([
      { name: "APITrace", repositoryUrl: APITRACE },
      { name: "BuildPulse", repositoryUrl: BUILDPULSE },
      { name: "DevGrowth", repositoryUrl: DEVGROWTH },
    ]);
  });

  it("new projects have no repository unless the admin enters one (no default)", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createProjectAction({ name: "APITrace" });
    expect(result.success && result.data.repositoryUrl).toBeNull();
  });

  it("refuses a repository already connected to another project, on create (any letter case)", async () => {
    setActor(await makeUser("ADMIN"));
    await createProjectAction({ name: "BuildPulse", repositoryUrl: BUILDPULSE });
    for (const repositoryUrl of [BUILDPULSE, "https://github.com/Company/BuildPulse.git"]) {
      const result = await createProjectAction({ name: "DevGrowth", repositoryUrl });
      expect(result, repositoryUrl).toEqual({
        success: false,
        error: 'This repository is already connected to the project "BuildPulse".',
        fieldErrors: {
          repositoryUrl: [
            'This repository is already connected to the project "BuildPulse". Each project needs its own repository.',
          ],
        },
      });
    }
    expect(await db.project.count()).toBe(1);
  });

  it("refuses another project's repository on edit, but re-saving a project's own URL is fine", async () => {
    setActor(await makeUser("ADMIN"));
    const pulse = await db.project.create({ data: { name: "BuildPulse", repositoryUrl: BUILDPULSE } });
    const growth = await db.project.create({ data: { name: "DevGrowth", repositoryUrl: DEVGROWTH } });

    const taken = await updateProjectAction({ id: growth.id, name: "DevGrowth", repositoryUrl: BUILDPULSE });
    expect(taken.success).toBe(false);
    expect(!taken.success && taken.fieldErrors?.repositoryUrl?.[0]).toMatch(/already connected to the project "BuildPulse"/);
    expect((await db.project.findUnique({ where: { id: growth.id } }))?.repositoryUrl).toBe(DEVGROWTH);

    const same = await updateProjectAction({ id: pulse.id, name: "BuildPulse", description: "x", repositoryUrl: BUILDPULSE });
    expect(same.success).toBe(true);
  });

  it("the database itself refuses a shared repository (unique index)", async () => {
    await db.project.create({ data: { name: "BuildPulse", repositoryUrl: BUILDPULSE } });
    await expect(db.project.create({ data: { name: "DevGrowth", repositoryUrl: BUILDPULSE } })).rejects.toThrow();
  });

  it("many projects may have no repository at the same time", async () => {
    await makeProject("A");
    await makeProject("B");
    setActor(await makeUser("ADMIN"));
    expect((await createProjectAction({ name: "C", repositoryUrl: "" })).success).toBe(true);
    expect(await db.project.count({ where: { repositoryUrl: null } })).toBe(3);
  });
});

describe("pull requests take the repository from their project", () => {
  it("each PR shows its own project's repository, with no mixing", async () => {
    const admin = await makeUser("ADMIN");
    const dev = await makeUser("DEVELOPER");
    const pulse = await db.project.create({ data: { name: "BuildPulse", repositoryUrl: "https://github.com/company/buildpulse" } });
    const growth = await db.project.create({ data: { name: "DevGrowth", repositoryUrl: "https://github.com/company/devgrowth" } });
    const bare = await makeProject("NoRepo");
    for (const p of [pulse, growth, bare]) await addMember(p.id, dev.id);

    setActor(dev);
    const created: Record<string, string | null> = {};
    for (const p of [pulse, growth, bare]) {
      const result = await createPullRequestAction({ projectId: p.id, developerId: dev.id, title: `Work on ${p.name}`, status: "OPEN", sourceBranch: "feature/x", targetBranch: "main" });
      expect(result.success, p.name).toBe(true);
      if (result.success) created[result.data.project.name] = result.data.project.repositoryUrl;
    }
    expect(created).toEqual({
      BuildPulse: "https://github.com/company/buildpulse",
      DevGrowth: "https://github.com/company/devgrowth",
      NoRepo: null,
    });

    const list = await listPullRequests(admin);
    for (const pr of list) {
      const project = await db.project.findUniqueOrThrow({ where: { id: pr.project.id } });
      expect(pr.project.repositoryUrl, pr.title).toBe(project.repositoryUrl);
    }
  });

  it("a PR follows its project when the admin changes the repository", async () => {
    const { admin, dev, project } = await makeWorld();
    const pr = await makePullRequest(project.id, dev.id);
    await updateProject(admin, { id: project.id, name: project.name, description: null, repositoryUrl: "https://github.com/company/new" });
    expect((await getPullRequestDetails(dev, pr.id)).project.repositoryUrl).toBe("https://github.com/company/new");
  });

  it("the New PR form gets each project's own repository", async () => {
    const dev = await makeUser("DEVELOPER");
    const pulse = await db.project.create({ data: { name: "BuildPulse", repositoryUrl: "https://github.com/company/buildpulse" } });
    const growth = await db.project.create({ data: { name: "DevGrowth" } });
    await db.project.create({ data: { name: "Other", repositoryUrl: "https://github.com/company/other" } }); // not a member
    await addMember(pulse.id, dev.id);
    await addMember(growth.id, dev.id);
    const options = await listPullRequestFormOptions(dev);
    expect(options.map((o) => [o.name, o.repositoryUrl])).toEqual([
      ["BuildPulse", "https://github.com/company/buildpulse"],
      ["DevGrowth", null],
    ]);
  });
});

describe("developer: My Projects shows the assigned projects' repositories", () => {
  it("a newly assigned developer sees the project with its repository URL", async () => {
    const admin = await makeUser("ADMIN");
    const dev = await makeUser("DEVELOPER");
    const project = await db.project.create({
      data: { name: "BuildPulse", repositoryUrl: "https://github.com/company/buildpulse" },
    });
    expect(await listProjectOverview(dev)).toEqual([]);

    setActor(admin);
    expect((await addProjectMemberAction({ projectId: project.id, userId: dev.id })).success).toBe(true);

    const rows = await listProjectOverview(dev);
    expect(rows.map((p) => [p.name, p.repositoryUrl])).toEqual([
      ["BuildPulse", "https://github.com/company/buildpulse"],
    ]);
    expect((await getProjectDetails(dev, project.id)).repositoryUrl).toBe("https://github.com/company/buildpulse");
  });

  it("assigning twice does not create a duplicate membership", async () => {
    const { admin, dev, project } = await makeWorld();
    await expect(addProjectMember(admin, { projectId: project.id, userId: dev.id })).rejects.toThrow(
      "This user is already a member of the project."
    );
    expect(await db.projectMember.count({ where: { projectId: project.id, userId: dev.id } })).toBe(1);
  });

  it("each developer only sees their own projects' repositories", async () => {
    const devA = await makeUser("DEVELOPER");
    const devB = await makeUser("DEVELOPER");
    const pulse = await db.project.create({
      data: { name: "BuildPulse", repositoryUrl: "https://github.com/company/buildpulse" },
    });
    const growth = await db.project.create({
      data: { name: "DevGrowth", repositoryUrl: "https://github.com/company/devgrowth" },
    });
    await addMember(pulse.id, devA.id);
    await addMember(growth.id, devB.id);

    expect((await listProjectOverview(devA)).map((p) => p.repositoryUrl)).toEqual([
      "https://github.com/company/buildpulse",
    ]);
    expect((await listProjectOverview(devB)).map((p) => p.repositoryUrl)).toEqual([
      "https://github.com/company/devgrowth",
    ]);
    await expect(getProjectOverview(devA, growth.id)).rejects.toThrow("Project was not found.");
  });

  it("existing projects without a repository still work (null = Not Connected)", async () => {
    const { dev, project } = await makeWorld(); // created without a URL
    const [row] = await listProjectOverview(dev);
    expect(row).toMatchObject({ id: project.id, repositoryUrl: null });
  });
});
