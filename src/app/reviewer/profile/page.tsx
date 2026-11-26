import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { ReviewerProfileScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Profile" };

export default async function ReviewerProfilePage() {
  const user = await requireRole(["REVIEWER"]);
  return <ReviewerProfileScreen user={user} />;
}
