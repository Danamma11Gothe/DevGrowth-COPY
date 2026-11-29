import Link from "next/link";
import { FolderKanban } from "lucide-react";
import { ROLE_SEGMENT } from "@/authorization/role-paths";
import type { CurrentUser } from "@/authorization/guards";
import {
  getPullRequestDetails,
  listPullRequestFormOptions,
  listPullRequests,
} from "@/services/pull-request.service";
import { getReviewThread } from "@/services/review-comment.service";
import { listMistakeCategories } from "@/services/learning-resource.service";
import { orNotFound } from "@/lib/page-helpers";
import { formatDate, humanize, PR_STATUS_BADGE } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ToggleSection } from "@/components/ui/toggle-section";
import { PageHeader } from "@/components/layout/page-header";
import { PullRequestsTable } from "@/components/features/pull-requests/pull-requests-table";
import { RepositoryLink } from "@/components/features/projects/repository-link";
import { BranchComparison } from "@/components/features/pull-requests/branch-comparison";
import { NewPullRequest } from "@/components/features/pull-requests/new-pull-request";
import { GithubSyncPanel } from "@/components/features/pull-requests/github-sync-panel";
import { EditPullRequestForm } from "@/components/features/pull-requests/edit-pull-request-form";
import { PullRequestStatusControl } from "@/components/features/pull-requests/pull-request-status-control";
import { ReviewCommentsPanel } from "@/components/features/review/review-comments-panel";

const linkButton =
  "inline-flex h-9 items-center rounded-md bg-indigo-600 px-3 text-sm font-medium text-white shadow-sm hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2";

export async function PullRequestsScreen({ user, title }: { user: CurrentUser; title: string }) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  const pullRequests = await listPullRequests(user);
  const canCreate = user.role !== "REVIEWER";

  return (
    <>
      <PageHeader
        title={title}
        actions={
          canCreate ? (
            <Link href={`${basePath}/pull-requests/new`} className={linkButton}>
              New pull request
            </Link>
          ) : null
        }
      />
      <PullRequestsTable
        pullRequests={pullRequests}
        basePath={basePath}
        showDeveloper={user.role !== "DEVELOPER"}
        emptyText={
          user.role === "DEVELOPER"
            ? "Pull requests you open will appear here."
            : user.role === "REVIEWER"
              ? "No pull requests in your projects yet."
              : "Create the first pull request."
        }
      />
    </>
  );
}

export async function NewPullRequestScreen({ user }: { user: CurrentUser }) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  const projects = await listPullRequestFormOptions(user);
  const self = user.role === "DEVELOPER" ? { id: user.id, name: user.name } : undefined;

  return (
    <>
      <PageHeader title="New pull request" />
      {projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects available"
          description={self ? "Join a project first." : "Create a project first."}
        />
      ) : (
        <Card className="max-w-2xl">
          <CardContent>
            <NewPullRequest projects={projects} self={self} basePath={basePath} />
          </CardContent>
        </Card>
      )}
    </>
  );
}

export async function PullRequestDetailScreen({ user, pullRequestId }: { user: CurrentUser; pullRequestId: string }) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  // 404 for unknown ids and for PRs this user may not see.
  const pr = await orNotFound(getPullRequestDetails(user, pullRequestId));
  const [thread, categories] = await Promise.all([getReviewThread(user, pullRequestId), listMistakeCategories()]);

  const isOwner = user.role === "DEVELOPER" && pr.developer.id === user.id;
  const canEdit = user.role === "ADMIN" || isOwner;
  const developerHref =
    user.role === "DEVELOPER" ? `${basePath}/profile` : `${basePath}/developers/${pr.developer.id}`;

  return (
    <>
      <PageHeader
        title={`#${pr.number} ${pr.title}`}
        actions={<Badge variant={PR_STATUS_BADGE[pr.status]}>{humanize(pr.status)}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Description</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-line text-sm text-zinc-700">{pr.description ?? "No description."}</p>
            </CardContent>
          </Card>

          <ReviewCommentsPanel
            pullRequestId={pr.id}
            initialThread={thread}
            categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-zinc-500">Project</dt>
                  <dd>
                    <Link href={`${basePath}/projects/${pr.project.id}`} className="text-indigo-600 hover:underline">
                      {pr.project.name}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">GitHub Repository</dt>
                  <dd>
                    <RepositoryLink url={pr.project.repositoryUrl} />
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Developer</dt>
                  <dd>
                    <Link href={developerHref} className="text-indigo-600 hover:underline">
                      {pr.developer.name}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Branches</dt>
                  <dd>
                    <BranchComparison source={pr.sourceBranch} target={pr.targetBranch} />
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Assigned reviewer</dt>
                  <dd>{pr.reviewer?.name ?? <span className="text-zinc-500">Not assigned</span>}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Created</dt>
                  <dd>{formatDate(pr.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Last updated</dt>
                  <dd>{formatDate(pr.updatedAt)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>GitHub</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              <GithubSyncPanel
                pullRequestId={pr.id}
                status={pr.githubSyncStatus}
                number={pr.githubPrNumber}
                url={pr.githubUrl}
                error={pr.githubSyncError}
                canRetry={canEdit && pr.status !== "MERGED" && pr.status !== "CLOSED"}
              />
            </CardContent>
          </Card>

          {canEdit ? (
            <Card>
              <CardContent>
                <ToggleSection label="Edit pull request" variant="edit">
                  <EditPullRequestForm
                    pullRequest={{ id: pr.id, title: pr.title, description: pr.description, status: pr.status }}
                  />
                </ToggleSection>
              </CardContent>
            </Card>
          ) : null}

          {user.role === "REVIEWER" ? (
            <Card>
              <CardContent>
                <PullRequestStatusControl id={pr.id} status={pr.status} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
