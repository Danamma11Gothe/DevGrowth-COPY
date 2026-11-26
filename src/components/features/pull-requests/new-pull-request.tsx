"use client";

import { useRouter } from "next/navigation";
import { PullRequestForm, type PullRequestProjectOption } from "@/components/features/pull-requests/pull-request-form";

/** Wraps the form so that a successful create navigates to the new PR. */
export function NewPullRequest({
  projects,
  self,
  basePath,
}: {
  projects: PullRequestProjectOption[];
  self?: { id: string; name: string };
  basePath: string;
}) {
  const router = useRouter();
  return (
    <PullRequestForm
      projects={projects}
      self={self}
      onSuccess={(pr) => router.push(`${basePath}/pull-requests/${pr.id}`)}
    />
  );
}
