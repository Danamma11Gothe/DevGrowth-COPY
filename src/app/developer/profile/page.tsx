import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { DeveloperProfileScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Profile" };

/** A developer can only open their OWN profile: the id comes from the session, not the URL. */
export default async function DeveloperOwnProfilePage() {
  const user = await requireRole(["DEVELOPER"]);
  return <DeveloperProfileScreen user={user} developerId={user.id} isOwnProfile />;
}
