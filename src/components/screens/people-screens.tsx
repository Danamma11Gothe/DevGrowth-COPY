import Link from "next/link";
import { notFound } from "next/navigation";
import { FolderKanban, MessageSquareText } from "lucide-react";
import type { Role } from "@prisma/client";
import { ROLE_SEGMENT } from "@/authorization/role-paths";
import type { CurrentUser } from "@/authorization/guards";
import {
  getOwnProfile,
  getUserProfile,
  listDevelopersOverview,
  listReviewersOverview,
} from "@/services/developer.service";
import {
  getDeveloperFeedbackSummary,
  getDeveloperLearningRecommendations,
} from "@/services/feedback-analysis.service";
import { getDeveloperMonthlyTrend } from "@/services/analytics.service";
import { ChangePasswordForm } from "@/components/features/users/change-password-form";
import { RecommendationsList } from "@/components/features/learning/recommendations-list";
import { MonthlyTrendChart } from "@/components/charts/monthly-trend-chart";
import { orNotFound } from "@/lib/page-helpers";
import { formatDate } from "@/lib/format";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
      <PageHeader title="Developers" />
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
      <PageHeader title="Reviewers" />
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
 * A developer's profile as seen by an ADMIN or a REVIEWER (/admin/developers/[id],
 * /reviewer/developers/[id]). Who can open it is decided by the services: admin
 * (anyone), a reviewer sharing a project (and then only data from shared
 * projects). Everyone else gets the 404 page. A developer's own page is
 * OwnProfileScreen below.
 */
export async function DeveloperProfileScreen({ user, developerId }: { user: CurrentUser; developerId: string }) {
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
        title={profile.name}
        description={showEmail ? profile.email : undefined}
        actions={<Badge variant="info">{ROLE_LABEL[profile.role]}</Badge>}
      />
      {user.role === "REVIEWER" ? <p className="-mt-3 mb-6 text-sm text-zinc-600">Your projects only.</p> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Pull requests" value={profile.pullRequestCount} />
        <Stat label="Review comments received" value={profile.feedbackHistory.length} />
        <Stat label="Recurring categories" value={recurring.length} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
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
              <p className="text-sm text-zinc-600">No projects yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recurring categories</CardTitle>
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
              <p className="text-sm text-zinc-600">No recurring categories.</p>
            )}
            <p className="text-xs text-zinc-600">Same category, not necessarily the same mistake.</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <MonthlyTrendChart
          title="Progress over time"
          data={trend.map((p) => ({ month: p.month, value: p.distinctPullRequestCount }))}
        />
        <Card>
          <CardHeader>
            <CardTitle>Learning recommendations</CardTitle>
          </CardHeader>
          <CardContent>
            <RecommendationsList recommendations={recommendations.recommendations} />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>Recent feedback</CardTitle>
          <Link href={feedbackLink} className="text-sm font-medium text-indigo-700 hover:underline">
            View all feedback
          </Link>
        </CardHeader>
        <CardContent>
          {recentFeedback.length ? (
            <FeedbackItemsTable items={recentFeedback} basePath={basePath} showDeveloper={false} caption="Recent feedback" />
          ) : (
            <EmptyState icon={MessageSquareText} title="No feedback yet" />
          )}
        </CardContent>
      </Card>
    </>
  );
}

const ROLE_BADGE: Record<Role, BadgeVariant> = { ADMIN: "accent", DEVELOPER: "info", REVIEWER: "success" };

/**
 * Your OWN Profile page (developer and reviewer): profile facts only.
 * Feedback, recurring issues, learning and progress have their own pages,
 * so no analytics service is called here.
 */
export async function OwnProfileScreen({ user }: { user: CurrentUser }) {
  const profile = await getOwnProfile(user);
  const basePath = `/${ROLE_SEGMENT[user.role]}`;

  return (
    <>
      <PageHeader title="Profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-zinc-600">Role</dt>
                <dd className="mt-1">
                  <Badge variant={ROLE_BADGE[profile.role]}>{ROLE_LABEL[profile.role]}</Badge>
                </dd>
              </div>
              <div>
                <dt className="text-zinc-600">Member since</dt>
                <dd className="mt-1 font-medium text-zinc-900">{formatDate(profile.createdAt)}</dd>
              </div>
              {profile.pullRequestCount !== null ? (
                <div>
                  <dt className="text-zinc-600">Pull requests</dt>
                  <dd className="mt-1 font-medium tabular-nums text-zinc-900">{profile.pullRequestCount}</dd>
                </div>
              ) : null}
              {profile.commentsSubmitted !== null ? (
                <div>
                  <dt className="text-zinc-600">Comments submitted</dt>
                  <dd className="mt-1 font-medium tabular-nums text-zinc-900">{profile.commentsSubmitted}</dd>
                </div>
              ) : null}
            </dl>
            <EditProfileForm user={{ id: profile.id, name: profile.name, email: profile.email }} />
          </CardContent>
        </Card>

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
              <EmptyState icon={FolderKanban} title="No projects yet" description="An admin will add you to a project." />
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
