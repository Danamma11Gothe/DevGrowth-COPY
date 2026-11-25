import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/authorization/guards", () => import("./helpers/mock-guards"));

import { setActor } from "./helpers/mock-guards";
import { makeCategory, makeComment, makePullRequest, makeWorld, resetDb } from "./helpers/db";
import { db } from "@/lib/db";
import { getCategoryTrend, getLearningRecommendations } from "@/services/feedback-analysis.service";
import {
  getDeveloperImprovementTrendAction,
  getDeveloperLearningRecommendationsAction,
} from "@/actions/feedback.actions";

beforeEach(async () => {
  await resetDb();
  setActor(null);
});

const d = (iso: string) => new Date(iso);

describe("improvement tracking (category occurrences over time)", () => {
  it("groups by month and counts distinct PRs per month, with zero months filled in", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr1 = await makePullRequest(project.id, dev.id);
    const pr2 = await makePullRequest(project.id, dev.id);
    // August: 2 comments on pr1 + 1 on pr2 -> 2 distinct PRs, 3 comments
    await makeComment(pr1.id, reviewer.id, category.id, { createdAt: d("2026-08-03T10:00:00Z") });
    await makeComment(pr1.id, reviewer.id, category.id, { createdAt: d("2026-08-04T10:00:00Z") });
    await makeComment(pr2.id, reviewer.id, category.id, { createdAt: d("2026-08-20T10:00:00Z") });
    // October: 1 comment
    await makeComment(pr2.id, reviewer.id, category.id, { createdAt: d("2026-10-01T10:00:00Z") });

    const trend = await getCategoryTrend(db, dev.id, d("2026-11-15T00:00:00Z"));
    expect(trend.series).toHaveLength(1);
    expect(trend.series[0]?.points).toEqual([
      { month: "2026-08", distinctPullRequestCount: 2, commentCount: 3 },
      { month: "2026-09", distinctPullRequestCount: 0, commentCount: 0 },
      { month: "2026-10", distinctPullRequestCount: 1, commentCount: 1 },
      { month: "2026-11", distinctPullRequestCount: 0, commentCount: 0 },
    ]);
  });

  it("excludes NOT_APPLICABLE comments and keeps categories separate", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const security = await makeCategory("Security");
    const pr = await makePullRequest(project.id, dev.id);
    await makeComment(pr.id, reviewer.id, category.id, { createdAt: d("2026-11-01T00:00:00Z") });
    await makeComment(pr.id, reviewer.id, security.id, {
      status: "NOT_APPLICABLE",
      createdAt: d("2026-11-01T00:00:00Z"),
    });
    const trend = await getCategoryTrend(db, dev.id, d("2026-11-20T00:00:00Z"));
    expect(trend.series.map((s) => s.categoryId)).toEqual([category.id]);
  });

  it("returns data only: never claims a problem is solved, even with no recent feedback", async () => {
    const { reviewer, dev, project, category } = await makeWorld();
    const pr = await makePullRequest(project.id, dev.id);
    await makeComment(pr.id, reviewer.id, category.id, { createdAt: d("2026-01-10T00:00:00Z") });

    const trend = await getCategoryTrend(db, dev.id, d("2026-11-20T00:00:00Z"));
    const json = JSON.stringify(trend);
    expect(json).not.toMatch(/solved|fixed|improved|resolved/i);
    expect(trend.series[0]).not.toHaveProperty("isSolved");
    expect(trend.series[0]?.points.at(-1)).toEqual({ month: "2026-11", distinctPullRequestCount: 0, commentCount: 0 });
    expect(trend.note).toMatch(/not proof/);
  });

  it("a developer with no feedback gets an empty series", async () => {
    const { dev } = await makeWorld();
    expect((await getCategoryTrend(db, dev.id)).series).toEqual([]);
  });
});

describe("learning recommendations (category matching)", () => {
  async function recurringIn(categoryName: string, prCount: number, world: Awaited<ReturnType<typeof makeWorld>>) {
    const category = await makeCategory(categoryName);
    for (let i = 0; i < prCount; i++) {
      const pr = await makePullRequest(world.project.id, world.dev.id);
      await makeComment(pr.id, world.reviewer.id, category.id);
    }
    return category;
  }

  it("recommends resources only for recurring categories, ordered by distinct PR count", async () => {
    const world = await makeWorld();
    const nullSafety = await recurringIn("Null Safety", 3, world);
    const testing = await recurringIn("Testing", 2, world);
    const naming = await recurringIn("Naming", 1, world); // not recurring
    for (const [category, url] of [
      [nullSafety, "https://www.typescriptlang.org/docs/handbook/2/narrowing.html"],
      [testing, "https://vitest.dev/"],
      [naming, "https://google.github.io/styleguide/tsguide.html"],
    ] as const) {
      await db.learningResource.create({ data: { title: category.name, url, categoryId: category.id } });
    }

    const result = await getLearningRecommendations(db, world.dev.id);
    expect(result.recommendations.map((r) => [r.categoryName, r.distinctPullRequestCount])).toEqual([
      ["Null Safety", 3],
      ["Testing", 2],
    ]);
    expect(result.recommendations[0]?.resources.map((r) => r.url)).toEqual([
      "https://www.typescriptlang.org/docs/handbook/2/narrowing.html",
    ]);
    expect(result.criteria).toMatch(/category match only/);
  });

  it("a recurring category with no resources is listed with an empty list", async () => {
    const world = await makeWorld();
    await recurringIn("Performance", 2, world);
    const result = await getLearningRecommendations(db, world.dev.id);
    expect(result.recommendations).toEqual([
      expect.objectContaining({ categoryName: "Performance", resources: [] }),
    ]);
  });

  it("no recurring feedback means no recommendations", async () => {
    const world = await makeWorld();
    await recurringIn("Testing", 1, world);
    expect((await getLearningRecommendations(db, world.dev.id)).recommendations).toEqual([]);
  });
});

describe("feedback actions", () => {
  it("a developer can read their own trend and recommendations", async () => {
    const { dev } = await makeWorld();
    setActor(dev);
    expect((await getDeveloperImprovementTrendAction({ userId: dev.id })).success).toBe(true);
    expect((await getDeveloperLearningRecommendationsAction({ userId: dev.id })).success).toBe(true);
  });

  it("a developer cannot read another developer's analytics", async () => {
    const { dev, otherDev } = await makeWorld();
    setActor(otherDev);
    const result = await getDeveloperLearningRecommendationsAction({ userId: dev.id });
    expect(result).toEqual({ success: false, error: "You can only view your own profile and feedback." });
  });

  it("validates the userId", async () => {
    const { dev } = await makeWorld();
    setActor(dev);
    const result = await getDeveloperImprovementTrendAction({ userId: "" });
    expect(result.success === false && result.fieldErrors?.userId).toEqual(["User is required."]);
  });
});
