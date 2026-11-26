import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { ProgressScreen } from "@/components/screens/insights-screens";

export const metadata: Metadata = { title: "My Progress" };

export default async function DeveloperProgressPage() {
  const user = await requireRole(["DEVELOPER"]);
  return <ProgressScreen user={user} />;
}
