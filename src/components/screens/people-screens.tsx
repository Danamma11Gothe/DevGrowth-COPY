import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import type { Role } from "@prisma/client";
import { ROLE_SEGMENT } from "@/authorization/role-paths";
import type { CurrentUser } from "@/authorization/guards";
import {
  getUserProfile,
  listDevelopersOverview,
  listReviewersOverview,
} from "@/services/developer.service";
import {
  getDeveloperFeedbackSummary,
  getDeveloperLearningRecommendations,
} from "@/services/feedback-analysis.service";
import { getDeveloperMonthlyTrend, getReviewerDashboard } from "@/services/analytics.service";
import { listProjectOverview } from "@/services/project.service";
import { ChangePasswordForm } from "@/components/features/users/change-password-form";
import { RecommendationsList } from "@/components/features/learning/recommendations-list";
import { StatGrid } from "@/components/features/dashboard/stat-grid";
import { MonthlyTrendChart } from "@/components/charts/monthly-trend-chart";
import { orNotFound } from "@/lib/page-helpers";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleSection } from "@/components/ui/toggle-section";
import { PageHeader } from "@/components/layout/page-header";
import { CreateUserForm } from "@/components/features/users/create-user-form";
import { DevelopersTable } from "@/components/features/users/developers-table";
import { ReviewersTable } from "@/components/features/users/reviewers-table";
import { EditProfileForm } from "@/components/features/users/edit-profile-form";
import { FeedbackItemsTable } from "@/components/features/review/feedback-items-table";
import { ROLE_LABEL } from "@/lib/navigation";

/** Where each role's Review Feedback page lives. */
export const FEEDBACK_PATH: Record<Role, string> = {
  ADMIN: "/admin/review-feedback",
  DEVELOPER: "/developer/feedback",
  REVIEWER: "/reviewer/review-feedback",
};

function NewUserPanel({ role, label }: { role: "DEVELOPER" | "REVIEWER"; label: string }) {
  return (
    <ToggleSection label={label} variant="primary">
      <Card>
        <CardContent>
          <CreateUserForm defaultRole={role} />
        </CardContent>
      </Card>
    </ToggleSection>
  );
}

export async function DevelopersScreen({ user }: { user: CurrentUser }) {
  const developers = await listDevelopersOverview(user);
  return (
    <>
      <PageHeader title="Developers" description="Developer accounts, pull requests and feedback history." />
      {user.role === "ADMIN" ? <NewUserPanel role="DEVELOPER" label="New developer" /> : null}
      <div className="mt-6">
        <DevelopersTable developers={developers} basePath={`/${ROLE_SEGMENT[user.role]}`} showEmail={user.role === "ADMIN"} />
      </div>
    </>
  );
}

export async function ReviewersScreen({ user }: { user: CurrentUser }) {
  const reviewers = await listReviewersOverview(user);
  return (
    <>
      <PageHeader title="Reviewers" description="Reviewer accounts and the projects they review." />
      <NewUserPanel role="REVIEWER" label="New reviewer" />
      <div className="mt-6">
        <ReviewersTable reviewers={reviewers} />
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent>
        <p className="text-sm text-zinc-500">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">{value}</p>
      </CardContent>
    </Card>
  );
}

/**
 * A developer's profile. Who can open it is decided by the services:
 * admin (anyone), the developer themself, a reviewer sharing a project
 * (and then only data from shared projects). Everyone else gets the 404 page.
 */
export async function DeveloperProfileScreen({
  user,
  developerId,
  isOwnProfile = false,
}: {
  user: CurrentUser;
  developerId: string;
  isOwnProfile?: boolean;
}) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  const profile = await orNotFound(getUserProfile(user, developerId));
  if (profile.role !== "DEVELOPER") notFound();
  // All three are scoped to what this viewer may see.
  const [summary, recommendations, trend] = await Promise.all([
    getDeveloperFeedbackSummary(user, developerId),
    getDeveloperLearningRecommendations(user, developerId),
    getDeveloperMonthlyTrend(user, developerId),
  ]);

  const showEmail = user.role === "ADMIN" || profile.id === user.id;
  const recurring = summary.categories.filter((c) => c.isRecurring);
  const recentFeedback = profile.feedbackHistory.slice(0, 10);
  const feedbackLink =
    user.role === "DEVELOPER" ? FEEDBACK_PATH.DEVELOPER : `${FEEDBACK_PATH[user.role]}?developerId=${profile.id}`;

  return (
    <>
      <PageHeader
        title={isOwnProfile ? "Profile" : profile.name}
        description={showEmail ? profile.email : `${ROLE_LABEL[profile.role]}`}
        actions={<Badge variant="info">{ROLE_LABEL[profile.role]}</Badge>}
      />
      {user.role === "REVIEWER" ? (
        <p className="-mt-3 mb-6 text-sm text-zinc-500">Showing only projects and feedback from projects you review.</p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Pull requests" value={profile.pullRequestCount} />
        <Stat label="Review comments received" value={profile.feedbackHistory.length} />
        <Stat label="Recurring categories" value={recurring.length} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {isOwnProfile ? (
          <Card>
            <CardHeader>
              <CardTitle>Your details</CardTitle>
            </CardHeader>
            <CardContent>
              <EditProfileForm user={{ id: profile.id, name: profile.name, email: profile.email }} />
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Projects</CardTitle>
          </CardHeader>
          <CardContent>
            {profile.projects.length ? (
              <ul className="space-y-1 text-sm">
                {profile.projects.map((p) => (
                  <li key={p.id}>
                    <Link href={`${basePath}/projects/${p.id}`} className="text-indigo-600 hover:underline">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-500">Not a member of any project.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recurring categories</CardTitle>
            <CardDescription>Same category in at least {summary.threshold} different pull requests.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {recurring.length ? (
              <Table>
                <TableCaption>Recurring categories</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Pull requests</TableHead>
                    <TableHead className="text-right">Comments</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recurring.map((c) => (
                    <TableRow key={c.categoryId}>
                      <TableCell>
                        {c.categoryName}{" "}
                        {c.hasDisputedComments ? <Badge variant="warning">{c.disputedCommentCount} disputed</Badge> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{c.distinctPullRequestCount}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.totalCommentCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-zinc-500">No recurring categories.</p>
            )}
            <p className="text-xs text-zinc-500">{summary.criteria}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <MonthlyTrendChart
          title="Progress over time"
          description="Pull requests that received feedback each month (last 6 months)."
          data={trend.map((p) => ({ month: p.month, value: p.distinctPullRequestCount }))}
        />
        <Card>
          <CardHeader>
            <CardTitle>Learning recommendations</CardTitle>
            <CardDescription>Matched to recurring categories.</CardDescription>
          </CardHeader>
          <CardContent>
            <RecommendationsList recommendations={recommendations.recommendations} />
          </CardContent>
        </Card>
        {isOwnProfile ? (
          <Card>
            <CardHeader>
              <CardTitle>Change password</CardTitle>
            </CardHeader>
            <CardContent>
              <ChangePasswordForm />
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle>Recent feedback</CardTitle>
            <CardDescription>The 10 newest review comments.</CardDescription>
          </div>
          <Link href={feedbackLink} className="text-sm font-medium text-indigo-600 hover:underline">
            View all feedback
          </Link>
        </CardHeader>
        <CardContent>
          {recentFeedback.length ? (
            <FeedbackItemsTable items={recentFeedback} basePath={basePath} showDeveloper={false} caption="Recent feedback" />
          ) : (
            <EmptyState icon={MessageSquareText} title="No feedback yet" description="Review comments will appear here." />
          )}
        </CardContent>
      </Card>
    </>
  );
}

/** Reviewer "Profile": own details and the projects they review. */
export async function ReviewerProfileScreen({ user }: { user: CurrentUser }) {
  const [projects, dashboard] = await Promise.all([listProjectOverview(user), getReviewerDashboard(user)]);
  return (
    <>
      <PageHeader title="Profile" description={user.email} actions={<Badge variant="success">{ROLE_LABEL[user.role]}</Badge>} />
      <div className="mb-6">
        <StatGrid
          stats={[
            { label: "Assigned projects", value: dashboard.totals.assignedProjects },
            { label: "Comments you submitted", value: dashboard.totals.commentsSubmitted },
            { label: "Open feedback in your projects", value: dashboard.totals.openFeedback },
          ]}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your details</CardTitle>
          </CardHeader>
          <CardContent>
            <EditProfileForm user={{ id: user.id, name: user.name, email: user.email }} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Projects you review</CardTitle>
          </CardHeader>
          <CardContent>
            {projects.length ? (
              <ul className="space-y-1 text-sm">
                {projects.map((p) => (
                  <li key={p.id}>
                    <Link href={`/reviewer/projects/${p.id}`} className="text-indigo-600 hover:underline">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-500">You are not assigned to any project yet.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
