import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { OwnProfileScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Profile" };

/** A reviewer's OWN profile: the user comes from the session, never from the URL. */
export default async function ReviewerProfilePage() {
  const user = await requireRole(["REVIEWER"]);
  return <OwnProfileScreen user={user} />;
}
