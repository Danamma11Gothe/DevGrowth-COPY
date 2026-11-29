"use client";

import { useRouter } from "next/navigation";
import { PullRequestForm, type PullRequestProjectOption } from "@/components/features/pull-requests/pull-request-form";
import { showToast } from "@/components/ui/toast";
import type { CreatedPullRequest } from "@/services/pull-request.service";

/** Toast for the GitHub part of creating a PR (the DevGrowth PR is always saved). */
function toastGithubOutcome({ github }: CreatedPullRequest): void {
  if (github.result === "synced") showToast("success", `Created and opened on GitHub as #${github.number}`);
  else if (github.result === "failed") showToast("warning", `Created in DevGrowth. GitHub sync failed: ${github.message}`);
  else showToast("success", "Pull request created.");
}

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
      onSuccess={(pr) => {
        toastGithubOutcome(pr);
        router.push(`${basePath}/pull-requests/${pr.id}`);
      }}
    />
  );
}
