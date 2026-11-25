"use client";

import { useQuery } from "@tanstack/react-query";
import { listProjectMembersAction } from "@/actions/project.actions";
import { queryKeys, unwrapResult } from "@/hooks/query-keys";

/** Members of a project with their PR counts (client-side read via a server action). */
export function useProjectMembers(projectId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.projectMembers(projectId ?? ""),
    queryFn: () => unwrapResult(listProjectMembersAction({ projectId })),
    enabled: Boolean(projectId),
  });
}
