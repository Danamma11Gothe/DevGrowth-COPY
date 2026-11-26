import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { assertIdParam } from "@/lib/page-helpers";
import { DeveloperProfileScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Developer profile" };

type Props = { params: Promise<{ developerId: string }> };

export default async function ReviewerDeveloperProfilePage({ params }: Props) {
  const user = await requireRole(["REVIEWER"]);
  const { developerId } = await params;
  return <DeveloperProfileScreen user={user} developerId={assertIdParam(developerId)} />;
}
