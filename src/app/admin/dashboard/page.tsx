import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { AdminDashboardScreen } from "@/components/screens/dashboard-screens";

export const metadata: Metadata = { title: "Dashboard" };

export default async function AdminDashboardPage() {
  // Pages re-check too: layouts do not re-render on client-side navigation.
  const user = await requireRole(["ADMIN"]);
  return <AdminDashboardScreen user={user} />;
}
