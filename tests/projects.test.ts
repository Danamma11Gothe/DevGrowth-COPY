import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { addMember, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { createProjectSchema } from "@/validations/project.schema";
import {
  addProjectMember,
  createProject,
  deleteProject,
  getProjectDetails,
  listProjectMembers,
  listProjects,
  removeProjectMember,
  updateProject,
} from "@/services/project.service";
import {
  addProjectMemberAction,
  createProjectAction,
  deleteProjectAction,
  listProjectMembersAction,
} from "@/actions/project.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

describe("project validation", () => {
  it("trims the name and turns an empty description into null", () => {
    expect(createProjectSchema.parse({ name: "  Atlas  ", description: "" })).toEqual({
      name: "Atlas",
      description: null,
      repositoryUrl: null,
    });
  });

  it("rejects a missing or blank name with a clear message", () => {
    const result = createProjectSchema.safeParse({ name: "   " });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Project name is required.");
  });

});

describe("project service", () => {
  it("admin can create, edit and read a project", async () => {
    const admin = await makeUser("ADMIN");
    const created = await createProject(admin, { name: "Atlas", description: null, repositoryUrl: null });
    expect(created).toMatchObject({ name: "Atlas", _count: { members: 0, pullRequests: 0 } });

    const updated = await updateProject(admin, { id: created.id, name: "Atlas 2", description: "New", repositoryUrl: null });
    expect(updated.name).toBe("Atlas 2");
    expect((await getProjectDetails(admin, created.id)).description).toBe("New");
  });

  it("rejects a duplicate project name (P2002) with a friendly message", async () => {
    const admin = await makeUser("ADMIN");
    await createProject(admin, { name: "Atlas", description: null, repositoryUrl: null });
    await expect(createProject(admin, { name: "Atlas", description: null, repositoryUrl: null })).rejects.toThrow(
      "A project with this name already exists."
    );
  });

  it("returns 'not found' when editing a missing project (P2025)", async () => {
    const admin = await makeUser("ADMIN");
    await expect(
      updateProject(admin, { id: "missing", name: "X", description: null, repositoryUrl: null })
    ).rejects.toThrow("Project was not found.");
  });

  it("non-admins cannot create, edit or delete projects", async () => {
    const { reviewer, dev, project } = await makeWorld();
    for (const actor of [reviewer, dev]) {
      await expect(createProject(actor, { name: "Nope", description: null, repositoryUrl: null })).rejects.toThrow(/Only admins/);
      await expect(updateProject(actor, { id: project.id, name: "Nope", description: null, repositoryUrl: null })).rejects.toThrow(/Only admins/);
      await expect(deleteProject(actor, project.id)).rejects.toThrow(/Only admins/);
    }
  });

  it("members can read their project; non-members cannot", async () => {
    const { dev, reviewer, outsiderDev, outsiderReviewer, project } = await makeWorld();
    await expect(getProjectDetails(dev, project.id)).resolves.toMatchObject({ id: project.id });
    await expect(getProjectDetails(reviewer, project.id)).resolves.toMatchObject({ id: project.id });
    // Non-members get "not found" (404), never a page confirming the project exists (D1).
    await expect(getProjectDetails(outsiderDev, project.id)).rejects.toThrow("Project was not found.");
    await expect(getProjectDetails(outsiderReviewer, project.id)).rejects.toThrow("Project was not found.");
  });

  it("listProjects shows all projects to admins and only memberships to others", async () => {
    const { admin, dev, outsiderDev } = await makeWorld();
    await createProject(admin, { name: "Second", description: null, repositoryUrl: null });
    expect(await listProjects(admin)).toHaveLength(2);
    expect(await listProjects(dev)).toHaveLength(1);
    expect(await listProjects(outsiderDev)).toHaveLength(0);
  });


  it("deletes an empty project and cascades its memberships", async () => {
    const { admin, project } = await makeWorld();
    await deleteProject(admin, project.id);
    expect(await db.project.count()).toBe(0);
    expect(await db.projectMember.count()).toBe(0);
  });

  it("refuses to delete a project that still has pull requests", async () => {
    const { admin, dev, project } = await makeWorld();
    await makePullRequest(project.id, dev.id);
    await expect(deleteProject(admin, project.id)).rejects.toThrow(/still has 1 pull request/);
    expect(await db.project.count()).toBe(1);
  });

  it("returns 'not found' when deleting a missing project", async () => {
    const admin = await makeUser("ADMIN");
    await expect(deleteProject(admin, "missing")).rejects.toThrow("Project was not found.");
  });

  it("adds and removes members, rejecting duplicates and admins", async () => {
    const { admin, project, outsiderDev, dev } = await makeWorld();
    await addProjectMember(admin, { projectId: project.id, userId: outsiderDev.id });
    await expect(addProjectMember(admin, { projectId: project.id, userId: outsiderDev.id })).rejects.toThrow(
      "This user is already a member of the project."
    );
    await expect(addProjectMember(admin, { projectId: project.id, userId: admin.id })).rejects.toThrow(
      "Admins already have access to every project."
    );
    await expect(addProjectMember(admin, { projectId: project.id, userId: "missing" })).rejects.toThrow("User was not found.");

    await removeProjectMember(admin, { projectId: project.id, userId: dev.id });
    await expect(removeProjectMember(admin, { projectId: project.id, userId: dev.id })).rejects.toThrow(
      "This user is not a member of the project."
    );
  });

  it("removing a member keeps their pull requests", async () => {
    const { admin, project, dev } = await makeWorld();
    await makePullRequest(project.id, dev.id);
    await removeProjectMember(admin, { projectId: project.id, userId: dev.id });
    expect(await db.pullRequest.count({ where: { developerId: dev.id } })).toBe(1);
  });

  it("lists members with PR counts for THIS project only, without password hashes", async () => {
    const { admin, project, dev, otherDev } = await makeWorld();
    const other = await db.project.create({ data: { name: "Other" } });
    await addMember(other.id, dev.id);
    await makePullRequest(project.id, dev.id);
    await makePullRequest(project.id, dev.id);
    await makePullRequest(other.id, dev.id); // must not be counted

    const members = await listProjectMembers(admin, project.id);
    expect(members).toHaveLength(3);
    expect(members.find((m) => m.userId === dev.id)?.pullRequestCount).toBe(2);
    expect(members.find((m) => m.userId === otherDev.id)?.pullRequestCount).toBe(0);
    expect(JSON.stringify(members)).not.toContain("passwordHash");
  });
});

describe("project actions", () => {
  it("returns field errors for invalid input", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createProjectAction({ name: "" });
    expect(result).toEqual({
      success: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: { name: ["Project name is required."] },
    });
  });


  it("creates a project for an admin", async () => {
    setActor(await makeUser("ADMIN"));
    const result = await createProjectAction({ name: "Atlas", description: "  " });
    expect(result.success && result.data.name).toBe("Atlas");
  });

  it("blocks non-admins at the guard (redirect)", async () => {
    setActor(await makeUser("DEVELOPER"));
    await expect(createProjectAction({ name: "Atlas" })).rejects.toThrow(/NEXT_REDIRECT/);
  });

  it("blocks anonymous users", async () => {
    await expect(listProjectMembersAction({ projectId: "x" })).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("turns service errors into { success: false, error }", async () => {
    const { admin, dev, project } = await makeWorld();
    setActor(admin);
    const dup = await addProjectMemberAction({ projectId: project.id, userId: dev.id });
    expect(dup).toEqual({ success: false, error: "This user is already a member of the project." });

    await makePullRequest(project.id, dev.id);
    const del = await deleteProjectAction({ projectId: project.id });
    expect(del.success).toBe(false);
  });

  it("a developer cannot list members of a project they do not belong to", async () => {
    const { outsiderDev, project } = await makeWorld();
    setActor(outsiderDev);
    expect(await listProjectMembersAction({ projectId: project.id })).toEqual({
      success: false,
      error: "Project was not found.",
    });
  });
});
