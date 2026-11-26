import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { LearningResourcesScreen } from "@/components/screens/learning-screens";

export const metadata: Metadata = { title: "Learning Resources" };

export default async function DeveloperLearningResourcesPage() {
  const user = await requireRole(["DEVELOPER"]);
  return <LearningResourcesScreen user={user} />;
}
