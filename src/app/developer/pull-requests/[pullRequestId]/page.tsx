import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { assertIdParam } from "@/lib/page-helpers";
import { PullRequestDetailScreen } from "@/components/screens/pull-request-screens";

export const metadata: Metadata = { title: "Pull request" };

type Props = { params: Promise<{ pullRequestId: string }> };

export default async function DeveloperPullRequestDetailPage({ params }: Props) {
  const user = await requireRole(["DEVELOPER"]);
  const { pullRequestId } = await params;
  return <PullRequestDetailScreen user={user} pullRequestId={assertIdParam(pullRequestId)} />;
}
