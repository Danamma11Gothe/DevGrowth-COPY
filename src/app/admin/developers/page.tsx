import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { DevelopersScreen } from "@/components/screens/people-screens";

export const metadata: Metadata = { title: "Developers" };

export default async function AdminDevelopersPage() {
  const user = await requireRole(["ADMIN"]);
  return <DevelopersScreen user={user} />;
}
