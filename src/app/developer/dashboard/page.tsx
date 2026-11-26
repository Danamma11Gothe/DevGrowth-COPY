import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { DeveloperDashboardScreen } from "@/components/screens/dashboard-screens";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DeveloperDashboardPage() {
  // Pages re-check too: layouts do not re-render on client-side navigation.
  const user = await requireRole(["DEVELOPER"]);
  return <DeveloperDashboardScreen user={user} />;
}
