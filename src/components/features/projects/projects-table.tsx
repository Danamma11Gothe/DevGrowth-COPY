import Link from "next/link";
import { FolderKanban } from "lucide-react";
import type { ProjectOverview } from "@/services/project.service";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProjectStatusBadge } from "@/components/features/projects/project-status-badge";
import { RepositoryLink } from "@/components/features/projects/repository-link";

export function ProjectsTable({
  projects,
  basePath,
  emptyText,
}: {
  projects: ProjectOverview[];
  /** "/admin", "/developer" or "/reviewer" */
  basePath: string;
  emptyText: string;
}) {
  if (projects.length === 0) {
    return <EmptyState icon={FolderKanban} title="No projects yet" description={emptyText} />;
  }
  return (
    <Table>
      <TableCaption>Projects</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="hidden md:table-cell">Description</TableHead>
          <TableHead>GitHub Repository</TableHead>
          <TableHead className="text-right">Developers</TableHead>
          <TableHead className="text-right">Pull requests</TableHead>
          <TableHead>
            Status <span className="font-normal normal-case">(derived)</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {projects.map((project) => (
          <TableRow key={project.id}>
            <TableCell>
              <Link
                href={`${basePath}/projects/${project.id}`}
                className="font-medium text-zinc-900 hover:text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm"
              >
                {project.name}
              </Link>
            </TableCell>
            <TableCell className="hidden max-w-md truncate md:table-cell">
              {project.description ?? <span className="text-zinc-400">—</span>}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <RepositoryLink url={project.repositoryUrl} />
            </TableCell>
            <TableCell className="text-right tabular-nums">{project.developerCount}</TableCell>
            <TableCell className="text-right tabular-nums">{project.pullRequestCount}</TableCell>
            <TableCell>
              <ProjectStatusBadge status={project.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
