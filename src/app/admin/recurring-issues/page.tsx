import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { RecurringIssuesScreen } from "@/components/screens/insights-screens";

export const metadata: Metadata = { title: "Recurring Issues" };

export default async function AdminRecurringIssuesPage() {
  const user = await requireRole(["ADMIN"]);
  return <RecurringIssuesScreen user={user} />;
}
