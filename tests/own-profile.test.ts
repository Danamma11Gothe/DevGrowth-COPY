import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { addMember, makeComment, makeProject, makePullRequest, makeUser, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { getOwnProfile } from "@/services/developer.service";

beforeEach(async () => {
  await resetDb();
});

describe("getOwnProfile (own Profile page)", () => {
  it("developer: own details, own projects, own pull request count only", async () => {
    const { dev, otherDev, reviewer, project, category } = await makeWorld();
    const pr1 = await makePullRequest(project.id, dev.id);
    await makePullRequest(project.id, dev.id);
    await makePullRequest(project.id, otherDev.id); // someone else's: not counted
    await makeComment(pr1.id, reviewer.id, category.id);

    const profile = await getOwnProfile(dev);
    const stored = await db.user.findUniqueOrThrow({ where: { id: dev.id } });

    expect(profile).toEqual({
      id: dev.id,
      name: stored.name,
      email: stored.email,
      role: "DEVELOPER",
      createdAt: stored.createdAt,
      projects: [{ id: project.id, name: project.name }],
      pullRequestCount: 2,
      commentsSubmitted: null,
    });
  });

  it("reviewer: counts only the comments they wrote; no pull request count", async () => {
    const { dev, reviewer, outsiderReviewer, project, category } = await makeWorld();
    const otherProject = await makeProject();
    await addMember(otherProject.id, outsiderReviewer.id);
    const pr = await makePullRequest(project.id, dev.id);
    await makeComment(pr.id, reviewer.id, category.id);
    await makeComment(pr.id, reviewer.id, category.id);
    await makeComment(pr.id, outsiderReviewer.id, category.id); // another reviewer's comment

    const profile = await getOwnProfile(reviewer);
    expect(profile.commentsSubmitted).toBe(2);
    expect(profile.pullRequestCount).toBeNull();
    expect(profile.projects).toEqual([{ id: project.id, name: project.name }]);
  });

  it("a user without projects gets an empty list (the page shows an empty state)", async () => {
    const newDev = await makeUser("DEVELOPER");
    const profile = await getOwnProfile(newDev);
    expect(profile.projects).toEqual([]);
    expect(profile.pullRequestCount).toBe(0);
  });

  it("only ever returns the caller's own row, and never passwordHash", async () => {
    const { dev, otherDev } = await makeWorld();
    const profile = await getOwnProfile(dev);
    expect(profile.id).toBe(dev.id);
    expect(profile.id).not.toBe(otherDev.id);
    expect(Object.keys(profile).sort()).toEqual(
      ["commentsSubmitted", "createdAt", "email", "id", "name", "projects", "pullRequestCount", "role"].sort()
    );
    expect(JSON.stringify(profile)).not.toContain("passwordHash");
  });

  it("an unknown actor is 'not found'", async () => {
    await expect(getOwnProfile({ id: "missing", role: "DEVELOPER" })).rejects.toThrow("User was not found.");
  });
});

describe("own Profile pages call no analytics", () => {
  const ROOT = path.resolve(__dirname, "..", "src");

  it("OwnProfileScreen uses getOwnProfile and none of the analytics/feedback services", () => {
    const source = readFileSync(path.join(ROOT, "components", "screens", "people-screens.tsx"), "utf8");
    const start = source.indexOf("export async function OwnProfileScreen");
    expect(start).toBeGreaterThan(-1);
    const nextExport = source.indexOf("\nexport ", start + 1);
    const body = source.slice(start, nextExport === -1 ? undefined : nextExport);

    expect(body).toContain("getOwnProfile(");
    for (const forbidden of [
      "getUserProfile",
      "getDeveloperFeedbackSummary",
      "getDeveloperLearningRecommendations",
      "getDeveloperMonthlyTrend",
      "getDeveloperImprovementTrend",
      "getReviewerDashboard",
      "FeedbackItemsTable",
      "MonthlyTrendChart",
      "RecommendationsList",
    ]) {
      expect(body, forbidden).not.toContain(forbidden);
    }
  });

  it.each(["developer", "reviewer"])("/%s/profile renders OwnProfileScreen", (area) => {
    const page = readFileSync(path.join(ROOT, "app", area, "profile", "page.tsx"), "utf8");
    expect(page).toContain("<OwnProfileScreen user={user} />");
    expect(page).toMatch(/requireRole\(\[/);
  });
});
