import type { ReactNode } from "react";
import { ROLE_SEGMENT } from "@/authorization/role-paths";
import type { CurrentUser } from "@/authorization/guards";
import {
  getProjectOverview,
  listMemberCandidates,
  listProjectMembers,
  listProjectOverview,
} from "@/services/project.service";
import { listPullRequests } from "@/services/pull-request.service";
import { orNotFound } from "@/lib/page-helpers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleSection } from "@/components/ui/toggle-section";
import { PageHeader } from "@/components/layout/page-header";
import { ProjectsTable } from "@/components/features/projects/projects-table";
import { NewProjectPanel } from "@/components/features/projects/new-project-panel";
import { ProjectForm } from "@/components/features/projects/project-form";
import { ProjectMembersCard, type MemberRow } from "@/components/features/projects/project-members-card";
import { ProjectStatusBadge } from "@/components/features/projects/project-status-badge";
import { RepositoryLink } from "@/components/features/projects/repository-link";
import { PullRequestsTable } from "@/components/features/pull-requests/pull-requests-table";

/*
 * "Screens" are async Server Components shared by the admin, developer and
 * reviewer pages. The PAGE calls requireRole() and passes the checked user in;
 * the screen fetches through services, which apply that user's scope.
 * Data flow: SQLite -> Prisma -> service (scoped) -> screen -> components.
 */

export async function ProjectsScreen({ user, title }: { user: CurrentUser; title: string }) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  const projects = await listProjectOverview(user);
  const isAdmin = user.role === "ADMIN";

  return (
    <>
      <PageHeader title={title} />
      {isAdmin ? <NewProjectPanel basePath={basePath} /> : null}
      <div className="mt-6">
        <ProjectsTable
          projects={projects}
          basePath={basePath}
          emptyText={isAdmin ? "Create the first project." : "An admin will add you to a project."}
        />
      </div>
    </>
  );
}

export async function ProjectDetailScreen({ user, projectId }: { user: CurrentUser; projectId: string }) {
  const basePath = `/${ROLE_SEGMENT[user.role]}`;
  const isAdmin = user.role === "ADMIN";

  // 404 for unknown ids AND for projects this user is not a member of.
  const project = await orNotFound(getProjectOverview(user, projectId));
  const [members, pullRequests, candidates] = await Promise.all([
    listProjectMembers(user, projectId),
    listPullRequests(user, { projectId }),
    isAdmin ? listMemberCandidates(user, projectId) : Promise.resolve([]),
  ]);

  // Only admins receive members' email addresses (never sent to other browsers).
  const memberRows: MemberRow[] = members.map((m) => ({
    userId: m.userId,
    name: m.name,
    role: m.role,
    pullRequestCount: m.pullRequestCount,
    ...(isAdmin ? { email: m.email } : {}),
  }));

  let actions: ReactNode = null;
  if (isAdmin) {
    actions = (
      <ToggleSection label="Edit project" variant="edit">
        <Card className="w-full sm:w-[28rem]">
          <CardContent>
            <ProjectForm
              project={{
                id: project.id,
                name: project.name,
                description: project.description,
                repositoryUrl: project.repositoryUrl,
              }}
            />
          </CardContent>
        </Card>
      </ToggleSection>
    );
  }

  return (
    <>
      <PageHeader title={project.name} description={project.description ?? undefined} />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-zinc-600">
        <ProjectStatusBadge status={project.status} />
        <span>{project.developerCount} developer{project.developerCount === 1 ? "" : "s"}</span>
        <span aria-hidden>·</span>
        <span>{project.pullRequestCount} pull request{project.pullRequestCount === 1 ? "" : "s"}</span>
        <span aria-hidden>·</span>
        <RepositoryLink url={project.repositoryUrl} />
      </div>
      {actions ? <div className="mb-6">{actions}</div> : null}

      <div className="space-y-6">
        <ProjectMembersCard projectId={project.id} members={memberRows} canManage={isAdmin} candidates={candidates} />
        <Card>
          <CardHeader>
            <CardTitle>{user.role === "DEVELOPER" ? "Your pull requests in this project" : "Pull requests"}</CardTitle>
          </CardHeader>
          <CardContent>
            <PullRequestsTable
              pullRequests={pullRequests}
              basePath={basePath}
              showProject={false}
              showDeveloper={user.role !== "DEVELOPER"}
              emptyText="No pull requests in this project yet."
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
