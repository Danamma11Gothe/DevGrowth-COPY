import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { NewPullRequestScreen } from "@/components/screens/pull-request-screens";

export const metadata: Metadata = { title: "New pull request" };

export default async function DeveloperNewPullRequestPage() {
  const user = await requireRole(["DEVELOPER"]);
  return <NewPullRequestScreen user={user} />;
}
