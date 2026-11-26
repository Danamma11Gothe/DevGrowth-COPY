import Link from "next/link";
import { UserCheck } from "lucide-react";
import type { ReviewerOverview } from "@/services/developer.service";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Admin-only list of reviewers. */
export function ReviewersTable({ reviewers }: { reviewers: ReviewerOverview[] }) {
  if (reviewers.length === 0) {
    return <EmptyState icon={UserCheck} title="No reviewers yet" description="Create a reviewer account to get started." />;
  }
  return (
    <Table>
      <TableCaption>Reviewers</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Projects</TableHead>
          <TableHead className="text-right">Comments written</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {reviewers.map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              <span className="font-medium text-zinc-900">{r.name}</span>
              <span className="block text-xs text-zinc-500">{r.email}</span>
            </TableCell>
            <TableCell>
              {r.projects.length ? (
                <ul className="flex flex-wrap gap-x-3 gap-y-1">
                  {r.projects.map((p) => (
                    <li key={p.id}>
                      <Link href={`/admin/projects/${p.id}`} className="text-indigo-600 hover:underline">
                        {p.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-zinc-400">No projects</span>
              )}
            </TableCell>
            <TableCell className="text-right tabular-nums">{r.commentsWritten}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
