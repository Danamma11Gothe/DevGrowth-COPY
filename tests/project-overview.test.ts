import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeProject, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { getProjectOverview, listMemberCandidates, listProjectOverview } from "@/services/project.service";

beforeEach(resetDb);

describe("project overview (list page)", () => {
  it("counts developers (not reviewers) and pull requests", async () => {
    const { admin, project, dev } = await makeWorld(); // reviewer + 2 developers
    await makePullRequest(project.id, dev.id);
    await makePullRequest(project.id, dev.id);
    const [row] = await listProjectOverview(admin);
    expect(row).toMatchObject({ name: project.name, developerCount: 2, pullRequestCount: 2 });
  });

  it("derives ACTIVE from open / in-review / changes-requested PRs, otherwise IDLE", async () => {
    const { admin, project, dev } = await makeWorld();
    expect((await getProjectOverview(admin, project.id)).status).toBe("IDLE"); // no PRs

    const pr = await makePullRequest(project.id, dev.id);
    for (const status of ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"] as const) {
      await db.pullRequest.update({ where: { id: pr.id }, data: { status } });
      expect((await getProjectOverview(admin, project.id)).status, status).toBe("ACTIVE");
    }
    for (const status of ["MERGED", "CLOSED"] as const) {
      await db.pullRequest.update({ where: { id: pr.id }, data: { status } });
      expect((await getProjectOverview(admin, project.id)).status, status).toBe("IDLE");
    }
  });

  it("non-admins only see projects they are members of", async () => {
    const { admin, reviewer, dev, outsiderDev } = await makeWorld();
    const other = await makeProject("Zeta");
    await addMember(other.id, outsiderDev.id);
    expect((await listProjectOverview(admin)).length).toBe(2);
    expect((await listProjectOverview(reviewer)).map((p) => p.name)).not.toContain("Zeta");
    expect((await listProjectOverview(dev)).length).toBe(1);
    expect((await listProjectOverview(outsiderDev)).map((p) => p.name)).toEqual(["Zeta"]);
  });

  it("a non-member opening a project gets 'not found'", async () => {
    const { outsiderReviewer, project } = await makeWorld();
    await expect(getProjectOverview(outsiderReviewer, project.id)).rejects.toThrow("Project was not found.");
  });
});

describe("member candidates", () => {
  it("lists developers and reviewers who are not members yet (never admins)", async () => {
    const { admin, project, outsiderDev, outsiderReviewer } = await makeWorld();
    const ids = (await listMemberCandidates(admin, project.id)).map((u) => u.id).sort();
    expect(ids).toEqual([outsiderDev.id, outsiderReviewer.id].sort());
  });

  it("is admin-only", async () => {
    const { reviewer, project } = await makeWorld();
    await expect(listMemberCandidates(reviewer, project.id)).rejects.toThrow(/Only admins/);
    await expect(listMemberCandidates(await makeUser("DEVELOPER"), project.id)).rejects.toThrow(/Only admins/);
  });
});
