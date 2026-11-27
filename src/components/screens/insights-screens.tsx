import Link from "next/link";
import { ExternalLink, Repeat, TrendingUp } from "lucide-react";
import { ROLE_SEGMENT } from "@/authorization/role-paths";
import type { CurrentUser } from "@/authorization/guards";
import { getTeamInsights, listRecurringIssues, type RecurringIssue } from "@/services/analytics.service";
import { getDeveloperImprovementTrend } from "@/services/feedback-analysis.service";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { StatGrid } from "@/components/features/dashboard/stat-grid";
import { MonthlyTrendChart } from "@/components/charts/monthly-trend-chart";
import { CategoryBarChart } from "@/components/charts/category-bar-chart";

/** Kept visible (one short line): recurring means the same CATEGORY, not the same mistake. */
const SAME_CATEGORY_NOTE = "Same category, not necessarily the same mistake.";

/** Safeguard footnote, shown only on Team Insights and My Progress (also in every chart's screen-reader summary). */
const ZERO_MONTH_NOTE = "A month with 0 does not mean an issue is fixed.";

// ---------------------------------------------------------------------------
// Recurring Issues (all roles, scoped)
// ---------------------------------------------------------------------------

export async function RecurringIssuesScreen({ user }: { user: CurrentUser }) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  const { issues, threshold } = await listRecurringIssues(user);

  // Group by category (the list is already sorted by category, then developer name).
  const groups = new Map<string, { name: string; issues: RecurringIssue[] }>();
  for (const issue of issues) {
    const group = groups.get(issue.category.id) ?? { name: issue.category.name, issues: [] };
    group.issues.push(issue);
    groups.set(issue.category.id, group);
  }

  return (
    <>
      <PageHeader title="Recurring Issues" description={SAME_CATEGORY_NOTE} />
      {issues.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="No recurring issues"
          description={`Nothing has appeared in ${threshold} or more different pull requests in the same category.`}
        />
      ) : (
        <div className="space-y-6">
          {[...groups.entries()].map(([categoryId, group]) => (
            <Card key={categoryId}>
              <CardHeader>
                <CardTitle>{group.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {group.issues.map((issue) => (
                  <section
                    key={`${issue.developer.id}-${categoryId}`}
                    aria-label={`${group.name}: ${issue.developer.name}`}
                    className="rounded-md border border-zinc-200 p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {user.role === "DEVELOPER" ? (
                        <span className="font-medium text-zinc-900">You</span>
                      ) : (
                        <Link
                          href={`${basePath}/developers/${issue.developer.id}`}
                          className="font-medium text-indigo-600 hover:underline"
                        >
                          {issue.developer.name}
                        </Link>
                      )}
                      <span className="text-zinc-600">
                        · {issue.distinctPullRequestCount} pull requests · {issue.totalCommentCount} comments · latest{" "}
                        {formatDate(issue.latestOccurrence)}
                      </span>
                      {issue.hasDisputedComments ? (
                        <Badge variant="warning">{issue.disputedCommentCount} disputed</Badge>
                      ) : null}
                    </div>
                    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {issue.matchedPullRequests.map((pr) => (
                        <li key={pr.id}>
                          <Link href={`${basePath}/pull-requests/${pr.id}`} className="text-indigo-600 hover:underline">
                            #{pr.number} {pr.title}
                          </Link>{" "}
                          <span className="text-xs text-zinc-500">({pr.projectName})</span>
                        </li>
                      ))}
                    </ul>
                    {issue.recommendations.length ? (
                      <div className="mt-3 text-sm">
                        <span className="text-zinc-500">Learning: </span>
                        {issue.recommendations.map((r, i) => (
                          <span key={r.id}>
                            {i > 0 ? ", " : ""}
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                            >
                              {r.title}
                              <ExternalLink aria-hidden className="size-3" />
                              <span className="sr-only">(opens in a new tab)</span>
                            </a>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </section>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Team Insights (admin + reviewer) — categories and counts only
// ---------------------------------------------------------------------------

export async function TeamInsightsScreen({ user }: { user: CurrentUser }) {
  const t = await getTeamInsights(user);

  return (
    <>
      {/* Reviewers only see their own projects: say so in one short line. */}
      <PageHeader title="Team Insights" description={t.scope === "ALL_PROJECTS" ? undefined : "Your projects only."} />
      <StatGrid
        stats={[
          { label: "Recurring issues", value: t.recurring.totalRecurringIssues },
          { label: "Developers with recurring feedback", value: t.recurring.developersWithRecurringFeedback },
          { label: "Categories with feedback", value: t.categories.filter((c) => c.commentCount > 0).length },
        ]}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <CategoryBarChart
          title="Most common categories"
          data={t.mostCommon.map((c) => ({ name: c.categoryName, value: c.distinctPullRequestCount }))}
        />
        <MonthlyTrendChart
          title="Feedback over time"
          footnote={ZERO_MONTH_NOTE}
          data={t.monthlyTrend.map((p) => ({ month: p.month, value: p.distinctPullRequestCount }))}
        />
        <Card>
          <CardHeader>
            <CardTitle>Recurring issues by category</CardTitle>
          </CardHeader>
          <CardContent>
            {t.recurring.byCategory.length ? (
              <Table>
                <TableCaption>Recurring issues by category</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Recurring issues</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {t.recurring.byCategory.map((c) => (
                    <TableRow key={c.categoryId}>
                      <TableCell>{c.categoryName}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.recurringIssueCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-zinc-500">No recurring issues.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Least frequent categories</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableCaption>Least frequent categories</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Pull requests</TableHead>
                  <TableHead className="text-right">Comments</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {t.leastFrequent.map((c) => (
                  <TableRow key={c.categoryId}>
                    <TableCell>{c.categoryName}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.distinctPullRequestCount}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.commentCount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Team-wide learning needs</CardTitle>
            </CardHeader>
            <CardContent>
              {t.learningNeeds.length ? (
                <ul className="space-y-3">
                  {t.learningNeeds.map((need) => (
                    <li key={need.categoryId} className="text-sm">
                      <p className="font-medium text-zinc-900">
                        {need.categoryName}{" "}
                        <span className="font-normal text-zinc-500">
                          · {need.recurringIssueCount} recurring issue{need.recurringIssueCount === 1 ? "" : "s"} ·{" "}
                          {need.resourceCount} resource{need.resourceCount === 1 ? "" : "s"}
                        </span>
                      </p>
                      {need.resources.length ? (
                        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                          {need.resources.map((r) => (
                            <li key={r.id}>
                              <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                                {r.title}
                                <span className="sr-only"> (opens in a new tab)</span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-zinc-600">No resources yet.</p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-zinc-600">No learning needs right now.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// My Progress (developer) — data only, never "solved"
// ---------------------------------------------------------------------------

export async function ProgressScreen({ user }: { user: CurrentUser }) {
  const trend = await getDeveloperImprovementTrend(user, user.id);
  return (
    <>
      <PageHeader title="My Progress" />
      {trend.series.length === 0 ? (
        <EmptyState icon={TrendingUp} title="No feedback yet" description="Counts appear after your first review comment." />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            {trend.series.map((series) => (
              <MonthlyTrendChart
                key={series.categoryId}
                title={series.categoryName}
                data={series.points.map((p) => ({ month: p.month, value: p.distinctPullRequestCount }))}
              />
            ))}
          </div>
          {/* The safeguard, once for the page (every chart also says it to screen readers). */}
          <p className="mt-4 text-xs text-zinc-600">{ZERO_MONTH_NOTE}</p>
        </>
      )}
    </>
  );
}
