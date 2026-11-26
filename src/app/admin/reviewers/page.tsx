import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { ReviewersScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Reviewers" };

export default async function AdminReviewersPage() {
  const user = await requireRole(["ADMIN"]);
  return <ReviewersScreen user={user} />;
}
