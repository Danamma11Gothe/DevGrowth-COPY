import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { findNavItem } from "@/lib/navigation";
import { PullRequestsScreen } from "@/components/screens/pull-request-screens";

const nav = findNavItem("ADMIN", "/admin/pull-requests");

export const metadata: Metadata = { title: nav?.label ?? "Pull Requests" };

export default async function AdminPullRequestsPage() {
  const user = await requireRole(["ADMIN"]);
  return <PullRequestsScreen user={user} title={nav?.label ?? "Pull Requests"} description={nav?.description ?? ""} />;
}
