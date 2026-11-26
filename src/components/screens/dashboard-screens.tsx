import type { CurrentUser } from "@/authorization/guards";
import {
  getAdminDashboard,
  getDeveloperDashboard,
  getReviewerDashboard,
} from "@/services/analytics.service";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { StatGrid } from "@/components/features/dashboard/stat-grid";
import { RecentCommentsList, RecentPullRequestsList } from "@/components/features/dashboard/recent-lists";
import { RecommendationsList } from "@/components/features/learning/recommendations-list";
import { MonthlyTrendChart } from "@/components/charts/monthly-trend-chart";
import { CategoryBarChart } from "@/components/charts/category-bar-chart";

/*
 * Dashboards. Every number comes from analytics.service, which applies the
 * user's scope. Chart data flow: SQLite -> Prisma -> service (plain arrays)
 * -> this Server Component -> client chart component (props).
 */

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export async function AdminDashboardScreen({ user }: { user: CurrentUser }) {
  const d = await getAdminDashboard(user);
  return (
    <>
      <PageHeader title={`Welcome, ${user.name}`} description="Organisation overview. Counts only; no individual rankings." />
      <StatGrid
        stats={[
          { label: "Projects", value: d.totals.projects, href: "/admin/projects" },
          { label: "Developers", value: d.totals.developers, href: "/admin/developers" },
          { label: "Reviewers", value: d.totals.reviewers, href: "/admin/reviewers" },
          { label: "Pull requests", value: d.totals.pullRequests, href: "/admin/pull-requests" },
          { label: "Review comments", value: d.totals.reviewComments, href: "/admin/review-feedback" },
          {
            label: "Categories with recurring feedback",
            value: d.totals.recurringCategories,
            href: "/admin/recurring-issues",
            hint: "Same category in 2+ pull requests of one developer.",
          },
        ]}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <MonthlyTrendChart
          title="Team feedback trend"
          description="Different pull requests that received feedback each month (last 6 months)."
          data={d.monthlyTrend.map((p) => ({ month: p.month, value: p.distinctPullRequestCount }))}
        />
        <CategoryBarChart
          title="Most common categories"
          description="By number of different pull requests (Not applicable excluded)."
          data={d.mostCommonCategories.map((c) => ({ name: c.categoryName, value: c.distinctPullRequestCount }))}
        />
        <Section title="Recent pull requests">
          <RecentPullRequestsList pullRequests={d.recentPullRequests} basePath="/admin" />
        </Section>
        <Section title="Recent review comments">
          <RecentCommentsList comments={d.recentComments} basePath="/admin" />
        </Section>
      </div>
    </>
  );
}

export async function DeveloperDashboardScreen({ user }: { user: CurrentUser }) {
  const d = await getDeveloperDashboard(user);
  return (
    <>
      <PageHeader title={`Welcome, ${user.name}`} description="Your pull requests and feedback at a glance." />
      <StatGrid
        stats={[
          { label: "My pull requests", value: d.totals.pullRequests, href: "/developer/pull-requests" },
          { label: "Review comments received", value: d.totals.reviewComments, href: "/developer/feedback" },
          { label: "Open feedback", value: d.totals.openFeedback, href: "/developer/feedback?status=OPEN" },
          { label: "Resolved feedback", value: d.totals.resolvedFeedback, href: "/developer/feedback?status=RESOLVED" },
          {
            label: "Recurring categories",
            value: d.totals.recurringCategories,
            href: "/developer/recurring-issues",
            hint: "Same category in 2+ of your pull requests.",
          },
        ]}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <MonthlyTrendChart
          title="My feedback over time"
          description="Your pull requests that received feedback each month (last 6 months)."
          data={d.monthlyTrend.map((p) => ({ month: p.month, value: p.distinctPullRequestCount }))}
        />
        <Section title="Learning recommendations" description="Matched to your recurring categories.">
          <RecommendationsList recommendations={d.recommendations} />
        </Section>
        <div className="lg:col-span-2">
          <Section title="Recent feedback">
            <RecentCommentsList comments={d.recentFeedback} basePath="/developer" emptyText="No feedback yet." />
          </Section>
        </div>
      </div>
      <p className="mt-4 text-xs text-zinc-500">{d.note}</p>
    </>
  );
}

export async function ReviewerDashboardScreen({ user }: { user: CurrentUser }) {
  const d = await getReviewerDashboard(user);
  return (
    <>
      <PageHeader title={`Welcome, ${user.name}`} description="Your projects and review activity." />
      <StatGrid
        stats={[
          { label: "Assigned projects", value: d.totals.assignedProjects, href: "/reviewer/projects" },
          { label: "Awaiting review", value: d.totals.awaitingReview, href: "/reviewer/pull-requests", hint: d.awaitingReviewDefinition },
          { label: "Comments you submitted", value: d.totals.commentsSubmitted },
          {
            label: "Open feedback",
            value: d.totals.openFeedback,
            href: "/reviewer/review-feedback?status=OPEN",
            hint: "Open comments in your projects (any reviewer).",
          },
          { label: "Resolved feedback", value: d.totals.resolvedFeedback, href: "/reviewer/review-feedback?status=RESOLVED" },
        ]}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Section title="Awaiting review" description={`${d.awaitingReviewDefinition} Waiting longest first.`}>
          <RecentPullRequestsList pullRequests={d.awaitingReview} basePath="/reviewer" emptyText="Nothing is awaiting review." />
        </Section>
        <CategoryBarChart
          title="Most common categories in your projects"
          description="By number of different pull requests (Not applicable excluded)."
          data={d.mostCommonCategories.map((c) => ({ name: c.categoryName, value: c.distinctPullRequestCount }))}
        />
        <div className="lg:col-span-2">
          <Section title="Your recent review activity">
            <RecentCommentsList comments={d.recentActivity} basePath="/reviewer" emptyText="You have not written any comments yet." />
          </Section>
        </div>
      </div>
    </>
  );
}
