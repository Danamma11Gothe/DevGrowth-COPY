import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { DashboardPlaceholder } from "@/components/layout/placeholders";

export const metadata: Metadata = { title: "Dashboard" };

export default async function ReviewerDashboardPage() {
  // Pages re-check too: layouts do not re-render on client-side navigation.
  const user = await requireRole(["REVIEWER"]);
  return <DashboardPlaceholder role="REVIEWER" userName={user.name} />;
}
