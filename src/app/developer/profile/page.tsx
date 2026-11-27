import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { OwnProfileScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Profile" };

/** A developer's OWN profile: the user comes from the session, never from the URL. */
export default async function DeveloperOwnProfilePage() {
  const user = await requireRole(["DEVELOPER"]);
  return <OwnProfileScreen user={user} />;
}
