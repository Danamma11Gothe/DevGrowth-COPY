import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { TeamInsightsScreen } from "@/components/screens/insights-screens";

export const metadata: Metadata = { title: "Team Insights" };

export default async function AdminTeamInsightsPage() {
  const user = await requireRole(["ADMIN"]);
  return <TeamInsightsScreen user={user} />;
}
